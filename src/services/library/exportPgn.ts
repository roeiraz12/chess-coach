import type { Game } from '../../model/types';
import { pgnFileName } from './library';

/**
 * Hands one game's PGN to the user: the phone's share sheet when it can share files
 * (save to Files, send to Chess.com, …), otherwise a normal download.
 * The text is pgnOriginal, exactly as it was imported.
 */
export async function exportPgn(game: Game): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const name = pgnFileName(game);
  const file = new File([game.pgnOriginal], name, { type: 'application/x-chess-pgn' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelled';
      // Some browsers refuse this file type: fall back to a download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return 'downloaded';
}
