/**
 * The facts of a whole game, per move of the user's (spec 6.4): tactical tags, opportunities,
 * opening-principle flags and the game phase. Computed from the positions and the engine lines
 * saved with the analysis; no engine search. Saved on MoveAnalysis (spec 13) so the profile can
 * count them over hundreds of games.
 */
import type {
  Color,
  GamePhase,
  OpeningPrincipleFlag,
  Opportunity,
  PositionEval,
  TacticalTheme,
} from '../../model/types';
import type { TreeNode } from '../pgn/tree';
import { positionOf } from '../game/position';
import { balance } from './board';
import { openingFlags } from './opening';
import { opportunitiesAt } from './opportunities';
import { phaseOf, tagsOfMove } from './tactics';
import { parseUci } from 'chessops/util';
import type { NormalMove } from 'chessops/types';

export interface MoveFacts {
  tags: TacticalTheme[];
  opportunities: Opportunity[];
  openingPrincipleFlags: OpeningPrincipleFlag[];
  phase?: GamePhase;
}

const none = (): MoveFacts => ({ tags: [], opportunities: [], openingPrincipleFlags: [] });

/** Facts for every move (index = ply − 1); the opponent's moves get none. */
export function gameFacts(
  line: TreeNode[],
  positions: PositionEval[],
  user: Color | null,
  bookPlies: ReadonlySet<number> = new Set(),
): MoveFacts[] {
  const moves = line.slice(1);
  const out = moves.map(none);
  if (!user) return out;
  const flags = openingFlags(
    line.slice(0, -1).map((n) => n.fen),
    moves.map((n) => n.uci),
    user,
    bookPlies,
  );
  let previousKeys = new Set<string>();
  moves.forEach((node, i) => {
    const ply = i + 1;
    const before = positionOf(line[ply - 1]!.fen);
    const evalBefore = positions[ply - 1];
    const evalAfter = positions[ply];
    if (!before || before.turn !== user) return;
    const move = parseUci(node.uci) as NormalMove | undefined;
    if (!move || !before.isLegal(move)) return;
    const facts = out[i]!;
    facts.phase = phaseOf(before, ply);
    facts.openingPrincipleFlags = flags[i] ?? [];
    const tags = new Set(tagsOfMove(before, move));
    if (evalBefore && evalAfter) {
      const twoBack = ply >= 2 ? positionOf(line[ply - 2]!.fen) : null;
      const { opportunities, keys } = opportunitiesAt(
        {
          before,
          baselineBalance: twoBack ? balance(twoBack, user) : balance(before, user),
          bestUci: evalBefore.bestUci,
          bestLine: evalBefore.lineUci,
          bestEval: evalBefore.eval,
          playedUci: node.uci,
          lineAfter: evalAfter.lineUci,
          evalAfter: evalAfter.eval,
        },
        previousKeys,
      );
      previousKeys = keys;
      facts.opportunities = opportunities;
      for (const o of opportunities) {
        if (o.kind !== 'attack' || o.found) continue;
        if (o.theme === 'mate' || o.theme === 'back-rank-mate') tags.add('missed-mate');
        else if (o.theme === 'hanging-capture') tags.add('missed-capture');
      }
    }
    facts.tags = [...tags];
  });
  return out;
}
