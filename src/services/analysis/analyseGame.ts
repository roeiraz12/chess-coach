/**
 * Analyses the main line of one game with the engine (spec 8.2).
 *
 * Pass 1: every position, MultiPV 1. Pass 2: MultiPV 3 on the position before every critical move
 * (the mover's win% dropped by CRITICAL_DROP_PCT or more).
 *
 * The analysis is saved after every position. Calling again for the same game and level continues
 * where it stopped: positions already in the record are not searched again.
 */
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
import { positionOf } from '../game/position';
import { uuidV5 } from '../pgn/hash';
import { parseGames } from '../pgn/parse';
import { mainline, type TreeNode } from '../pgn/tree';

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

/** Mate or stalemate: the result is known without the engine. */
function terminalEval(fen: string): PositionEval | null {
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

function legalMoveCount(fen: string): number {
  const pos = positionOf(fen);
  if (!pos) return 0;
  let n = 0;
  for (const dests of pos.allDests().values()) n += dests.size();
  return n;
}

/** One MoveAnalysis per move whose before and after positions are both analysed. */
export function buildMoves(
  positions: PositionEval[],
  line: TreeNode[],
  userColor: Color | null,
  nodes: number,
): MoveAnalysis[] {
  const moves: MoveAnalysis[] = [];
  for (let ply = 1; ply < positions.length; ply++) {
    const before = positions[ply - 1]!;
    const after = positions[ply]!;
    const node = line[ply]!;
    const fenBefore = line[ply - 1]!.fen;
    moves.push({
      ply,
      nodeId: node.id,
      positionKey: positionKey(fenBefore),
      isUserMove: userColor === moverOf(fenBefore),
      playedUci: node.uci,
      bestUci: before.bestUci ?? '',
      bestLineUci: before.lineUci,
      evalBefore: before.eval,
      evalAfter: after.eval,
      winPctBefore: before.winPct,
      winPctAfter: after.winPct,
      isBook: false, // A3
      isOnlyMove: legalMoveCount(fenBefore) === 1,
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

  const save = async (progress: Progress) => {
    analysis.lastAnalyzedPly = analysis.positions.length - 1;
    analysis.moves = buildMoves(analysis.positions, line, game.userColor, nodes);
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

  analysis.multiPv = critical.length > 0 ? PASS2_MULTIPV : 1;
  analysis.status = 'complete';
  await save({ done: total, total, pass: 2 });
  return analysis;
}
