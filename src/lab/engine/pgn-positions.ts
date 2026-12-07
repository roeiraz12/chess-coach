import { parsePgn, startingPosition } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { makeFen } from 'chessops/fen';
import { makeUci } from 'chessops/util';

export interface GamePositions {
  headers: Record<string, string>;
  /** fens[0] is the start; fens[i] is the position after ply i. */
  fens: string[];
  /** moves[i] is the move played from fens[i] (UCI). */
  moves: string[];
}

/** Turns a PGN text (one or many games) into the positions of each main line. Uses chessops. */
export function pgnToPositions(pgn: string): GamePositions[] {
  return parsePgn(pgn).map((game, index) => {
    const headers = Object.fromEntries(game.headers);
    const pos = startingPosition(game.headers).unwrap();
    const fens = [makeFen(pos.toSetup())];
    const moves: string[] = [];
    let ply = 0;
    for (const node of game.moves.mainline()) {
      const move = parseSan(pos, node.san);
      if (!move) {
        throw new Error(`Game ${index + 1}: illegal move "${node.san}" at ply ${ply + 1}`);
      }
      moves.push(makeUci(move));
      pos.play(move);
      fens.push(makeFen(pos.toSetup()));
      ply++;
    }
    return { headers, fens, moves };
  });
}
