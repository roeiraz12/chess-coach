import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { db } from '../../db/db';
import { importGames, NO_FILTERS } from '../../services/import/importGames';
import { lastGameId } from '../../services/game/lastGame';
import { analyseGame } from '../../services/analysis/analyseGame';
import type { AnalyseOptions } from '../../services/engine/engineService';
import type { EngineId, Game } from '../../model/types';
import { GamePage } from './GamePage';

const fixtures = import.meta.glob<string>('../../../fixtures/games/*.pgn', {
  query: '?raw',
  import: 'default',
  eager: true,
});

async function openFixture(name: string) {
  await db.games.clear();
  const { items } = await importGames(fixtures[`../../../fixtures/games/${name}`]!, {
    source: 'paste',
    filters: NO_FILTERS,
    username: 'coach_tester',
  });
  const id = items[0]!.gameId!;
  render(
    <MemoryRouter initialEntries={[`/game/${id}`]}>
      <Routes>
        <Route path="/game/:id" element={<GamePage />} />
      </Routes>
    </MemoryRouter>,
  );
  return id;
}

const current = () =>
  document.querySelector('[aria-current="true"]')?.textContent?.replace(/[⁦⁩]/g, '');

describe('game screen', () => {
  it('shows players, moves with variations, and remembers the game', async () => {
    const id = await openFixture('variations.pgn');
    expect(await screen.findByText('opponent_three')).toBeInTheDocument();
    expect(screen.getByText('Sicilian')).toBeInTheDocument(); // a comment inside a variation
    await waitFor(() => expect(lastGameId()).toBe(id));
  });

  it('navigates with the buttons, the keyboard and the move list', async () => {
    await openFixture('variations.pgn');
    const next = await screen.findByRole('button', { name: /הבא/ });
    expect(screen.getByRole('button', { name: /הקודם/ })).toBeDisabled();

    await userEvent.click(next);
    expect(current()).toBe('e4'); // the main line is a table: the number has its own column
    await userEvent.keyboard('{ArrowRight}');
    expect(current()).toBe('e5');
    await userEvent.keyboard('{End}');
    expect(current()).toBe('a6!');
    expect(next).toBeDisabled();
    await userEvent.keyboard('{Home}');
    expect(current()).toBeUndefined(); // the start position has no move

    await userEvent.click(screen.getByRole('button', { name: /3\. ♗c4/ }));
    expect(current()).toBe('3. ♗c4');
    await userEvent.click(screen.getByRole('button', { name: /סוף/ }));
    expect(current()).toBe('4. c3'); // the end of this variation
  });

  it('says so when the game does not exist', async () => {
    render(
      <MemoryRouter initialEntries={['/game/nope']}>
        <Routes>
          <Route path="/game/:id" element={<GamePage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText('המשחק לא נמצא')).toBeInTheDocument();
    expect(within(document.body).getByRole('link', { name: 'לספרייה' })).toHaveAttribute(
      'href',
      '/library',
    );
  });

  it('offers "what was better?" on the user\'s own mistake and plays the engine line', async () => {
    // 3...Nf6?? by the user (Black) lets White mate; the engine prefers 3...g6 4. Qf3.
    const before = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
    const afterNf6 = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
    const now = '2026-12-15T00:00:00.000Z';
    const game: Game = {
      id: 'scholar',
      pgnOriginal: '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0',
      pgnHash: 'scholar',
      source: 'paste',
      platform: 'chess.com',
      white: 'them',
      black: 'me',
      userColor: 'black',
      result: '1-0',
      date: null,
      speed: 'blitz',
      variant: 'standard',
      excludedFromStats: false,
      tags: [],
      ownerId: null,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    await db.games.clear();
    await db.analyses.clear();
    await db.games.add(game);
    const engine = {
      engineId: (): Promise<EngineId> =>
        Promise.resolve({ name: 'stockfish', version: '19', build: 'lite-single', nnueNet: 'x' }),
      analyse: (fen: string, options: AnalyseOptions) => {
        const mate = fen === afterNf6;
        const uciMoves = fen === before ? ['g7g6', 'h5f3', 'g8f6'] : ['a2a3'];
        const ev = mate ? { kind: 'mate' as const, value: 1 } : { kind: 'cp' as const, value: 0 };
        const lines = Array.from({ length: options.multiPv ?? 1 }, () => ({ uciMoves, eval: ev }));
        return Promise.resolve({ bestmove: uciMoves[0]!, lines, depth: 10 });
      },
    };
    await analyseGame({ game, profile: 'balanced', engine, database: db });
    // A finished deeper level too: it must not hide that the chosen level (balanced) is done.
    await analyseGame({ game, profile: 'deep', engine, database: db });

    render(
      <MemoryRouter initialEntries={['/game/scholar']}>
        <Routes>
          <Route path="/game/:id" element={<GamePage />} />
        </Routes>
      </MemoryRouter>,
    );
    // The game is analysed: its summary pops up, the user (Black) against the opponent.
    const summary = await screen.findByRole('dialog', { name: 'סיכום המשחק' });
    const cells = (name: RegExp) =>
      within(summary).getByRole('rowheader', { name }).parentElement!.querySelectorAll('td');
    expect([...cells(/טעות חמורה/)].map((c) => c.textContent)).toEqual(['1', '0']);
    expect(
      within(summary)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['אני', 'יריב', 'כל הדירוגים']); // the last: every other grade, under the key ones
    expect([...cells(/מסע ספר/)].map((c) => c.textContent)).toEqual(['2', '3']);
    expect(within(summary).queryByRole('rowheader', { name: /החמצת ניצחון/ })).toBeNull();
    expect(within(summary).getByRole('rowheader', { name: /הטוב ביותר/ })).toBeInTheDocument();
    await userEvent.click(within(summary).getByRole('button', { name: 'סגירה' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /סיכום/ }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'סגירה' }));

    const nf6 = await screen.findByRole('button', { name: /f6.*טעות חמורה/ });
    expect(screen.queryByRole('button', { name: 'מה עדיף?' })).toBeNull();
    await userEvent.click(nf6);
    await userEvent.click(screen.getByRole('button', { name: 'מה עדיף?' }));
    expect(screen.getByText('קו המנוע')).toBeInTheDocument();
    expect(current()).toMatch(/g6/);
    await userEvent.click(screen.getByRole('button', { name: 'חזרה לקו הראשי' }));
    expect(current()).toMatch(/h5/); // the position before the mistake
    // White's mate is the opponent's move: no button there.
    await userEvent.keyboard('{End}');
    expect(screen.queryByRole('button', { name: 'מה עדיף?' })).toBeNull();
  });
});
