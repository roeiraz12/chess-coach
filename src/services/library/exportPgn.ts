import type { Game } from '../../model/types';
import { handOverFile } from '../files/handOver';
import { pgnFileName } from './library';

/** One game's PGN, exactly as it was imported (pgnOriginal), shared or downloaded. */
export function exportPgn(game: Game): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const name = pgnFileName(game);
  return handOverFile(new File([game.pgnOriginal], name, { type: 'application/x-chess-pgn' }));
}
