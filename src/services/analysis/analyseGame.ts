/**
 * Analyses the main line of one game with the engine (spec 8.2).
 *
 * Pass 1: every position, MultiPV 1. Pass 2: MultiPV 3 on the position before every critical move
 * (the mover's win% dropped by CRITICAL_DROP_PCT or more).
 *
 * The analysis is saved after every position. Calling again for the same game and level continues
 * where it stopped: positions already in the record are not searched again.
 */
import { makeFen } from 'chessops/fen';
import { db as defaultDb, type ChessCoachDb } from '../../db/db';
import type {
  AnalysisProfile,
  Color,
  EngineId,
  Game,
  GameAnalysis,
  MoveAnalysis,
  PositionEval,
  SideCounts,
} from '../../model/types';
import { winPct } from '../engine/uci';
import { ALGORITHM_VERSION, CRITICAL_DROP_PCT, LEVEL_NODES, PASS2_MULTIPV } from '../engine/config';
import { AbortError, type EngineService, type Priority } from '../engine/engineService';
import { destsOf, positionOf } from '../game/position';
import { dropOf, keyMoments, goodMoments } from './moments';
import { gameFacts } from '../facts/game';
import { codeThreat, passTurn } from '../facts/board';
import { moveTimes, parseTimeControl, timeMarks } from './time';
import { gameAccuracy, gradeMove, moveAccuracy, forMover } from './grade';
import { findOpening, loadBook, type OpeningInfo } from '../openings/openings';
import { uuidV5 } from '../pgn/hash';
import { parseGames } from '../pgn/parse';
import { mainline, type TreeNode } from '../pgn/tree';
import { saveStats } from '../profile/stats';

export interface Progress {
  done: number;
  /** Grows once pass 1 ends and the critical positions are known. */
  total: number;
  pass: 1 | 2;
}

export interface AnalyseGameOptions {
  game: Game;
  profile: AnalysisProfile;
  engine: Pick<EngineService, 'engineId' | 'analyse'>;
  priority?: Priority;
  signal?: AbortSignal;
  /** Called after every saved position, with the record as saved. */
  onProgress?: (progress: Progress, analysis: GameAnalysis) => void;
  database?: ChessCoachDb;
}

const ANALYSIS_NAMESPACE = 'a3c9e0d2-5b1f-4e7a-9c86-2f4d1b0e7a53';

export function analysisId(gameId: string, profile: AnalysisProfile, engine: EngineId) {
  return uuidV5(
    [gameId, profile, engine.build, engine.version, engine.nnueNet].join('|'),
    ANALYSIS_NAMESPACE,
  );
}

/** The saved analysis of a game at a level, if any (newest engine wins if there are several). */
export async function findAnalysis(
  gameId: string,
  profile: AnalysisProfile,
  database: ChessCoachDb = defaultDb,
): Promise<GameAnalysis | undefined> {
  const all = await database.analyses.where({ gameId, profile }).toArray();
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** FEN without the move counters (PositionKey). */
export const positionKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

const moverOf = (fenBefore: string): Color => (fenBefore.split(' ')[1] === 'b' ? 'black' : 'white');

/** How much the side that moved lost, in win% points (negative = gained). */
export function moverDrop(before: PositionEval, after: PositionEval, mover: Color): number {
  const drop = before.winPct - after.winPct;
  return mover === 'white' ? drop : -drop;
}

/** Positions before a critical move: where pass 2 looks again. */
export function criticalPlies(positions: PositionEval[], line: TreeNode[]): number[] {
  const out: number[] = [];
  for (let ply = 1; ply < positions.length; ply++) {
    const before = positions[ply - 1]!;
    const after = positions[ply]!;
    if (before.bestUci === null) continue;
    if (moverDrop(before, after, moverOf(line[ply - 1]!.fen)) >= CRITICAL_DROP_PCT) {
      out.push(ply - 1);
    }
  }
  return out;
}

/** How many legal moves the side to move has (1 = forced). */
const legalMoveCount = (fen: string) =>
  [...destsOf(fen, false).values()].reduce((n, d: string[]) => n + d.length, 0);

/** Mate or stalemate: the result is known without the engine. */
export function terminalEval(fen: string): PositionEval | null {
  const pos = positionOf(fen);
  if (!pos) return null;
  if (pos.isCheckmate()) {
    return {
      ply: 0,
      bestUci: null,
      lineUci: [],
      eval: { kind: 'mate', value: 0 },
      winPct: pos.turn === 'white' ? 0 : 100,
      depth: 0,
    };
  }
  if (pos.isStalemate()) {
    return {
      ply: 0,
      bestUci: null,
      lineUci: [],
      eval: { kind: 'cp', value: 0 },
      winPct: 50,
      depth: 0,
    };
  }
  return null;
}

/**
 * One MoveAnalysis per move whose before and after positions are both analysed, graded (A3).
 * `bookPlies`: plies of moves that are in the opening book (from the openings data).
 */
export function buildMoves(
  positions: PositionEval[],
  line: TreeNode[],
  userColor: Color | null,
  nodes: number,
  bookPlies: ReadonlySet<number> = new Set(),
): MoveAnalysis[] {
  const moves: MoveAnalysis[] = [];
  for (let ply = 1; ply < positions.length; ply++) {
    const before = positions[ply - 1]!;
    const after = positions[ply]!;
    const node = line[ply]!;
    const fenBefore = line[ply - 1]!.fen;
    const mover = moverOf(fenBefore);
    const grade = gradeMove({
      mover,
      before,
      after,
      playedUci: node.uci,
      isBook: bookPlies.has(ply),
    });
    moves.push({
      ply,
      nodeId: node.id,
      positionKey: positionKey(fenBefore),
      isUserMove: userColor === mover,
      playedUci: node.uci,
      bestUci: before.bestUci ?? '',
      bestLineUci: before.lineUci,
      evalBefore: before.eval,
      evalAfter: after.eval,
      winPctBefore: before.winPct,
      winPctAfter: after.winPct,
      moveAccuracy: moveAccuracy(forMover(before.winPct, mover), forMover(after.winPct, mover)),
      classification: grade.classification,
      isBook: grade.classification === 'book',
      isOnlyMove: grade.isOnlyMove,
      isMissedWin: grade.isMissedWin,
      tags: [],
      openingPrincipleFlags: [],
      opportunities: [],
      underTimePressure: null,
      lines: before.lines,
      depth: before.depth,
      nodes,
      explanationStatus: 'none',
    });
  }
  return moves;
}

const zeroCounts = (): SideCounts => ({ blunders: 0, mistakes: 0, inaccuracies: 0, missedWins: 0 });

/** The opening's name, ECO and where the game left the book, kept on the game (spec 13). */
export async function saveOpening(game: Game, o: OpeningInfo, database: ChessCoachDb) {
  if (
    game.eco === o.eco &&
    game.openingName === o.openingName &&
    game.bookExitPly === o.bookExitPly
  ) {
    return;
  }
  await database.games.update(game.id, {
    eco: o.eco,
    openingName: o.openingName,
    bookExitPly: o.bookExitPly,
  });
}

/** Each side's accuracy, kept on the game so the library need not read the analyses (A3). */
export async function saveAccuracy(game: Game, analysis: GameAnalysis, database: ChessCoachDb) {
  if (analysis.status !== 'complete') return;
  await database.games.update(game.id, {
    accuracy: { white: analysis.accuracyWhite, black: analysis.accuracyBlack },
  });
}

/**
 * Everything computed from the saved evals, without the engine: grades, counts per side,
 * accuracy (A3.1), key and good moments, and time per move from the clocks (A3.2). Run after
 * every saved position, and again on old analyses when ALGORITHM_VERSION goes up (spec 8.6).
 */
export function deriveAnalysis(
  analysis: GameAnalysis,
  line: TreeNode[],
  userColor: Color | null,
  bookPlies: ReadonlySet<number> = new Set(),
  timeControl?: string,
): GameAnalysis {
  const times = moveTimes(line, parseTimeControl(timeControl));
  const moves = buildMoves(
    analysis.positions,
    line,
    userColor,
    analysis.nodesPerPosition,
    bookPlies,
  ).map((m) => {
    const time = times[m.ply - 1];
    return time
      ? { ...m, timeSpentMs: time.spentMs, underTimePressure: time.underPressure }
      : { ...m, timeSpentMs: undefined, underTimePressure: null };
  });
  // The facts (A4.1) once the analysis is complete: computing them after every saved position
  // would make a phone's analysis slow, and nothing shows them before.
  if (analysis.status === 'complete') {
    const facts = gameFacts(line, analysis.positions, userColor, bookPlies);
    for (const m of moves) Object.assign(m, facts[m.ply - 1]);
  }
  const startColor = moverOf(line[0]!.fen);
  const marks = timeMarks(
    moves.map((m) => ({
      ply: m.ply,
      isUserMove: m.isUserMove,
      isBook: m.isBook,
      timeSpentMs: m.timeSpentMs,
      underTimePressure: m.underTimePressure,
      drop: dropOf(m, moverOf(line[m.ply - 1]!.fen)),
      forced: legalMoveCount(line[m.ply - 1]!.fen) === 1,
    })),
    parseTimeControl(timeControl),
  );
  for (const m of moves) m.timeMark = marks.get(m.ply);
  const counts = { white: zeroCounts(), black: zeroCounts() };
  for (const m of moves) {
    const side = counts[moverOf(line[m.ply - 1]!.fen)];
    if (m.classification === 'blunder') side.blunders++;
    else if (m.classification === 'mistake') side.mistakes++;
    else if (m.classification === 'inaccuracy') side.inaccuracies++;
    if (m.isMissedWin) side.missedWins++; // a mark on top: the move is counted above too
  }
  const accuracy = gameAccuracy(
    analysis.positions.map((p) => p.winPct),
    moverOf(line[0]!.fen),
  );
  return {
    ...analysis,
    moves,
    counts,
    accuracyWhite: accuracy.white,
    accuracyBlack: accuracy.black,
    keyMomentPlies: keyMoments(moves, startColor),
    goodMomentPlies: goodMoments(moves, startColor),
    algorithmVersion: ALGORITHM_VERSION,
  };
}

export async function analyseGame(options: AnalyseGameOptions): Promise<GameAnalysis> {
  const { game, profile, engine, signal, onProgress } = options;
  const database = options.database ?? defaultDb;
  const priority = options.priority ?? 'foreground';
  const nodes = LEVEL_NODES[profile];

  if (game.variant !== 'standard') throw new Error('unsupported variant');
  const [parsed] = parseGames(game.pgnOriginal);
  if (!parsed?.ok) throw new Error('cannot read game');
  const line = mainline(parsed.tree);

  const engineId = await engine.engineId();
  const id = await analysisId(game.id, profile, engineId);
  const now = () => new Date().toISOString();
  const analysis: GameAnalysis = (await database.analyses.get(id)) ?? {
    id,
    gameId: game.id,
    engine: engineId,
    profile,
    nodesPerPosition: nodes,
    multiPv: 1,
    algorithmVersion: ALGORITHM_VERSION,
    status: 'partial',
    lastAnalyzedPly: -1,
    positions: [],
    moves: [],
    finalLineUci: [],
    counts: { white: zeroCounts(), black: zeroCounts() },
    keyMomentPlies: [],
    goodMomentPlies: [],
    ownerId: null,
    createdAt: now(),
    updatedAt: now(),
    deletedAt: null,
  };
  if (analysis.status === 'complete') return analysis;
  const opening = findOpening(line, await loadBook());
  await saveOpening(game, opening, database);
  const { bookPlies } = opening;

  const save = async (progress: Progress) => {
    analysis.lastAnalyzedPly = analysis.positions.length - 1;
    Object.assign(
      analysis,
      deriveAnalysis(analysis, line, game.userColor, bookPlies, game.timeControl),
    );
    analysis.updatedAt = now();
    await database.analyses.put(analysis);
    onProgress?.(progress, analysis);
  };
  const check = () => {
    if (signal?.aborted) throw new AbortError();
  };

  // Pass 1.
  for (let ply = analysis.positions.length; ply < line.length; ply++) {
    check();
    const fen = line[ply]!.fen;
    const terminal = terminalEval(fen);
    let result: PositionEval;
    if (terminal) {
      result = { ...terminal, ply };
    } else {
      const r = await engine.analyse(fen, { nodes, multiPv: 1, priority, signal });
      const top = r.lines[0];
      const ev = top?.eval ?? { kind: 'cp' as const, value: 0 };
      result = {
        ply,
        bestUci: r.bestmove,
        lineUci: top?.uciMoves ?? [r.bestmove],
        eval: ev,
        winPct: winPct(ev),
        depth: r.depth,
      };
    }
    analysis.positions.push(result);
    await save({ done: ply + 1, total: line.length, pass: 1 });
  }
  analysis.finalLineUci = analysis.positions.at(-1)?.lineUci ?? [];

  // Pass 2.
  const critical = criticalPlies(analysis.positions, line);
  const total = line.length + critical.length;
  let done = line.length + critical.filter((p) => analysis.positions[p]!.lines).length;
  for (const ply of critical) {
    const position = analysis.positions[ply]!;
    if (position.lines) continue;
    check();
    const r = await engine.analyse(line[ply]!.fen, {
      nodes,
      multiPv: PASS2_MULTIPV,
      priority,
      signal,
    });
    position.lines = r.lines;
    await save({ done: ++done, total, pass: 2 });
  }

  // Pass 3 (A4.1): the opponent's threat by the engine, only before the user's mistakes and
  // blunders that have no threat found in code (owner's choice: a few positions a game).
  // Saved whatever it is; engineThreat() decides, when it is read, whether it is a real threat.
  Object.assign(
    analysis,
    deriveAnalysis(analysis, line, game.userColor, bookPlies, game.timeControl),
  );
  for (const m of analysis.moves) {
    if (!m.isUserMove || (m.classification !== 'mistake' && m.classification !== 'blunder'))
      continue;
    const position = analysis.positions[m.ply - 1]!;
    if (position.threat) continue;
    const before = positionOf(line[m.ply - 1]!.fen);
    const theirs = before && !codeThreat(before) ? passTurn(before) : undefined;
    if (!theirs) continue;
    check();
    const r = await engine.analyse(makeFen(theirs.toSetup()), {
      nodes: Math.round(nodes / 2),
      multiPv: 1,
      priority,
      signal,
    });
    const top = r.lines[0];
    if (top && r.bestmove) position.threat = { uci: r.bestmove, eval: top.eval };
    await save({ done: total, total, pass: 2 }); // kept if the analysis stops here
  }

  analysis.multiPv = critical.length > 0 ? PASS2_MULTIPV : 1;
  analysis.status = 'complete';
  await save({ done: total, total, pass: 2 });
  await saveAccuracy(game, analysis, database);
  await saveStats(analysis, game, database);
  return analysis;
}
