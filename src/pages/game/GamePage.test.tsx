import 'fake-indexeddb/auto';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { createElement } from 'react';
import { db, DEFAULT_SETTINGS, saveProfile } from '../../db/db';
import type { BoardProps } from '../../components/Board/Board';
import { importGames, NO_FILTERS } from '../../services/import/importGames';
import { lastGameId } from '../../services/game/lastGame';
import { analyseGame } from '../../services/analysis/analyseGame';
import type { AnalyseOptions } from '../../services/engine/engineService';
import type { Color, EngineId, Game } from '../../model/types';
import { GamePage } from './GamePage';

// The real board, with a look at what the page gives it: jsdom cannot drag a piece.
const board = vi.hoisted(() => ({ props: undefined as unknown as BoardProps }));
vi.mock('../../components/Board/Board', async (original) => {
  const actual = await original<typeof import('../../components/Board/Board')>();
  return {
    ...actual,
    Board: (props: BoardProps) => {
      board.props = props;
      return createElement(actual.Board, props);
    },
  };
});

beforeEach(async () => {
  localStorage.clear();
  await db.jobs.clear();
  await db.settings.clear();
});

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

/**
 * 1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6?? 4. Qxf7#, the user is Black: 3...Nf6 lets White mate.
 * Analysed at balanced and deep with a fake engine whose line before 3...Nf6 is
 * `bestFromBefore`; then the game page is opened.
 */
async function openScholar(bestFromBefore: string[], userColor: Color | null = 'black', at = '') {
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
    userColor,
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
  await db.trainingItems.clear();
  await db.games.add(game);
  const engine = {
    engineId: (): Promise<EngineId> =>
      Promise.resolve({ name: 'stockfish', version: '19', build: 'lite-single', nnueNet: 'x' }),
    analyse: (fen: string, options: AnalyseOptions) => {
      const mate = fen === afterNf6;
      const uciMoves = fen === before ? bestFromBefore : ['a2a3'];
      const ev = mate ? { kind: 'mate' as const, value: 1 } : { kind: 'cp' as const, value: 0 };
      const lines = Array.from({ length: options.multiPv ?? 1 }, () => ({ uciMoves, eval: ev }));
      return Promise.resolve({ bestmove: uciMoves[0]!, lines, depth: 10 });
    },
  };
  await analyseGame({ game, profile: 'balanced', engine, database: db });
  // A finished deeper level too: it must not hide that the chosen level (balanced) is done.
  await analyseGame({ game, profile: 'deep', engine, database: db });
  return renderScholar(at);
}

const renderScholar = (at = '') =>
  render(
    <MemoryRouter initialEntries={[`/game/scholar${at}`]}>
      <Routes>
        <Route path="/game/:id" element={<GamePage />} />
      </Routes>
    </MemoryRouter>,
  );

const closeSummary = async () =>
  userEvent.click(await screen.findByRole('button', { name: 'סגירה' }));
const mistakeCard = () => screen.queryByRole('region', { name: 'מה עדיף?' });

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

  it("shows the user's own mistake before it, where another move may be tried", async () => {
    await openScholar(['g7g6', 'h5f3', 'g8f6']);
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

    expect(await screen.findByRole('button', { name: /f6.*טעות חמורה/ })).toBeInTheDocument();
    const card = () => screen.queryByRole('region', { name: 'מה עדיף?' });
    expect(card()).toBeNull(); // not on the start position
    // Before the mistake (owner's feedback): standing on 3. Qh5, where Black is about to go wrong.
    await userEvent.click(screen.getByRole('button', { name: /h5/ }));
    expect(card()).toHaveTextContent(/טעות חמורה · שיחקת.*f6/);
    // No training mode in the analysis (owner's ask): the mistake stays as a line, and another
    // move may be played right there on the board.
    expect(card()).toHaveTextContent(/אפשר לשחק כאן מסע אחר/);
    expect(screen.queryByRole('button', { name: 'מצא מסע טוב יותר' })).toBeNull();
    expect(screen.getByRole('button', { name: 'הבא' })).toBeInTheDocument();
    // White's mate is the opponent's move: no card there.
    await userEvent.keyboard('{End}');
    expect(card()).toBeNull();
  });

  it('hides "what was better?" when the user played the engine\'s own move', async () => {
    // Graded like Lichess, the engine's own move can still be a mistake when the evals disagree
    // (seen at the fast level). The grade stays; only the card, which would compare the move
    // with itself, is hidden (owner's decision).
    await openScholar(['g8f6', 'h5f7']);
    const summary = await screen.findByRole('dialog', { name: 'סיכום המשחק' });
    await userEvent.click(within(summary).getByRole('button', { name: 'סגירה' }));
    await screen.findByRole('button', { name: /f6.*טעות חמורה/ });
    await userEvent.click(screen.getByRole('button', { name: /h5/ })); // before the mistake
    expect(screen.queryByRole('region', { name: 'מה עדיף?' })).toBeNull();
  });

  it('opens the "summary" tab from the window, with the opening, and goes back by tap', async () => {
    await openScholar(['g7g6', 'h5f3']);
    const summary = await screen.findByRole('dialog', { name: 'סיכום המשחק' });
    expect(screen.getByRole('tab', { name: 'מסעים' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(within(summary).getByRole('button', { name: 'לסיכום המלא' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('tab', { name: 'סיכום' })).toHaveAttribute('aria-selected', 'true');
    const opening = await screen.findByRole('region', { name: 'פתיחה' });
    expect(opening).toHaveTextContent(/Bishop's Opening/);
    expect(opening).toHaveTextContent(/יציאה מהספר:.*3\. ♘f6/);
    expect(screen.queryByRole('button', { name: /e4/ })).toBeNull(); // the move list is hidden
    await userEvent.click(screen.getByRole('tab', { name: 'מסעים' }));
    expect(screen.getByRole('button', { name: /e4/ })).toBeInTheDocument();

    // The user's key moment: 3...Nf6, marked on the graph too. No good moments in this game.
    await userEvent.click(screen.getByRole('tab', { name: 'סיכום' }));
    const key = screen.getByRole('region', { name: 'רגעי מפתח' });
    expect(within(key).getAllByRole('button')).toHaveLength(1);
    expect(within(key).getByRole('button')).toHaveTextContent(/3\..*♘f6.*טעות חמורה.*−\d+%/);
    expect(screen.queryByRole('region', { name: 'רגעים טובים' })).toBeNull();
    expect(screen.getAllByTestId('graph-mark')).toHaveLength(1);
    // A tap: back in the moves, before the mistake, where "what was better?" waits.
    await userEvent.click(within(key).getByRole('button'));
    expect(screen.getByRole('tab', { name: 'מסעים' })).toHaveAttribute('aria-selected', 'true');
    expect(current()).toMatch(/h5/);
    expect(screen.getByRole('region', { name: 'מה עדיף?' })).toBeInTheDocument();
  });

  it('comes back to the same move, without the summary again', async () => {
    const page = await openScholar(['g7g6', 'h5f3']);
    await closeSummary();
    await userEvent.click(screen.getByRole('button', { name: /h5/ }));
    // A move of the user's own is not kept: the place is where it started.
    act(() => board.props.onMove('g7', 'g6'));
    expect(current()).toMatch(/g6/);
    page.unmount();

    renderScholar();
    await screen.findByRole('tab', { name: 'סיכום' }); // the analysis is read
    expect(current()).toMatch(/h5/);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('"to the game" from an exercise opens the position before the mistake, with no summary', async () => {
    const page = await openScholar(['g7g6', 'h5f3'], 'black', '?ply=5');
    await screen.findByRole('tab', { name: 'סיכום' });
    expect(current()).toMatch(/h5/);
    expect(mistakeCard()).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    page.unmount();
    renderScholar(); // coming back later: the same place, still no summary
    await screen.findByRole('tab', { name: 'סיכום' });
    expect(current()).toMatch(/h5/);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it("the phone's Back button closes the summary and stays in the game", async () => {
    await openScholar(['g7g6', 'h5f3']);
    await screen.findByRole('dialog', { name: 'סיכום המשחק' });
    act(() => window.history.back());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('tab', { name: 'סיכום' })).toBeInTheDocument();
  });

  it("keeps the answer hidden before a mistake while the user's variation is open", async () => {
    await openScholar(['g7g6', 'h5f3']);
    await closeSummary();
    act(() => board.props.onMove('d2', 'd4'));
    expect(current()).toMatch(/d4/);
    expect(screen.getByRole('button', { name: 'חזרה לקו הראשי' })).toBeInTheDocument();
    // On to the mistake in the game; the variation is still in the list.
    await userEvent.click(screen.getByRole('button', { name: /h5/ }));
    expect(screen.getByRole('button', { name: /d4/ })).toBeInTheDocument();
    expect(mistakeCard()).toHaveTextContent(/שיחקת.*f6/);
    expect(board.props).toMatchObject({ nextMoveBad: true, bestMove: undefined });
    expect(screen.queryByRole('button', { name: 'חזרה לקו הראשי' })).toBeNull();
    // The user's own try there: the mistake's card stays, now about the try.
    act(() => board.props.onMove('d8', 'e7'));
    expect(mistakeCard()).toHaveTextContent(/בודק/);
  });

  it('asks which colour the user played, and shows their mistakes at once', async () => {
    await openScholar(['g7g6', 'h5f3'], null);
    await closeSummary();
    await userEvent.click(screen.getByRole('button', { name: /h5/ }));
    expect(mistakeCard()).toBeNull();
    expect(board.props.orientation).toBe('white');
    const question = screen.getByRole('region', { name: 'באיזה צבע שיחקת?' });
    await userEvent.click(within(question).getByRole('button', { name: /me/ }));

    await waitFor(() => expect(mistakeCard()).toBeInTheDocument());
    expect(screen.queryByRole('region', { name: 'באיזה צבע שיחקת?' })).toBeNull();
    expect(board.props.orientation).toBe('black');
    expect((await db.games.get('scholar'))!.userColor).toBe('black');
    await waitFor(() => expect(screen.getAllByTestId('graph-mark')).toHaveLength(1)); // key moment
  });

  it('analyses only at the level from the settings, not at a guess before they are read', async () => {
    await saveProfile({ settings: { ...DEFAULT_SETTINGS, analysisProfile: 'fast' } });
    const id = await openFixture('variations.pgn');
    expect(await screen.findByText('רמת ניתוח: מהיר')).toBeInTheDocument();
    await waitFor(async () => expect(await db.jobs.count()).toBeGreaterThan(0));
    const levels = (await db.jobs.toArray()).filter((j) => j.gameId === id).map((j) => j.profile);
    expect(levels).toEqual(['fast']);
  });

  it('gives the board the same legal moves until the position changes', async () => {
    await openFixture('variations.pgn');
    const flip = await screen.findByRole('button', { name: /הפוך/ });
    const { dests } = board.props;
    await userEvent.click(flip);
    expect(board.props.orientation).toBe('black');
    expect(board.props.dests).toBe(dests);
  });
});
