/**
 * Reads PGN text off the main thread, so importing hundreds of games does not freeze the screen.
 * In: { text }. Out: progress messages, then { type: 'done', games } or { type: 'error' }.
 * The result (plain objects) is copied back to the page by the browser (structured clone).
 */
import { parseGames } from '../services/pgn/parse';
import type { PgnWorkerReply } from '../services/pgn/parseInWorker';

const reply = (message: PgnWorkerReply) => self.postMessage(message);

self.onmessage = (event: MessageEvent<{ text: string }>) => {
  try {
    const games = parseGames(event.data.text, (fraction, found) =>
      reply({ type: 'progress', fraction, games: found }),
    );
    reply({ type: 'done', games });
  } catch (e) {
    reply({ type: 'error', message: e instanceof Error ? e.message : String(e) });
  }
};
