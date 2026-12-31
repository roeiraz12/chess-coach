import 'fake-indexeddb/auto';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { newGame, saveBotGame, loadBotGame, type BotGame } from '../../services/bot/game';
import { saveToLibrary } from '../../services/bot/save';
import { isCheck } from '../../services/game/position';
import { db } from '../../db/db';
import { PlayPage } from './PlayPage';

const analyse = vi.fn((fen: string) =>
  Promise.resolve({
    bestmove: 'x',
    // The bot (Black) answers 1. e4 with e5; otherwise any legal-looking move is fine here.
    lines: [
      {
        uciMoves: [fen.includes(' b ') ? 'e7e5' : 'g1f3'],
        eval: { kind: 'cp' as const, value: 0 },
      },
    ],
    depth: 5,
  }),
);
vi.mock('../../services/engine/engineService', async (orig) => ({
  ...(await orig<typeof import('../../services/engine/engineService')>()),
  engineService: () => ({ analyse }),
}));

vi.mock('../../services/bot/save', async (orig) => {
  const real = await orig<typeof import('../../services/bot/save')>();
  return { ...real, saveToLibrary: vi.fn(real.saveToLibrary) };
});
vi.mock('../../services/game/position', async (orig) => {
  const real = await orig<typeof import('../../services/game/position')>();
  return { ...real, isCheck: vi.fn(real.isCheck) };
});
// chessground needs a real layout to be touched; the stand-in only reports the user's moves.
const board = vi.hoisted(() => ({ move: undefined as unknown as (a: string, b: string) => void }));
vi.mock('@lichess-org/chessground', () => ({
  Chessground: (
    _el: HTMLElement,
    config: { movable: { events: { after: typeof board.move } } },
  ) => {
    board.move = config.movable.events.after;
    return { state: { pieces: new Map() }, set: vi.fn(), destroy: vi.fn() };
  },
}));

const userPlays = (from: string, to: string) => act(() => board.move(from, to));
const button = (name: string | RegExp) => screen.getByRole('button', { name });

/** A game with the user as White, `moves` played, saved on the device. */
const saved = (moves: string[], more: Partial<BotGame> = {}) =>
  saveBotGame({ ...newGame({ level: 3, color: 'white', safety: true }), moves, ...more });

/** Something the test finishes when it wants to. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

const answer = (uci: string) => ({
  bestmove: uci,
  lines: [{ uciMoves: [uci], eval: { kind: 'cp' as const, value: 0 } }],
  depth: 5,
});

const setHidden = (hidden: boolean) =>
  act(() => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
    document.dispatchEvent(new Event('visibilitychange'));
  });

const HOUR = 3_600_000;
const FOOLS_MATE = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];

const renderPage = () =>
  render(
    <MemoryRouter>
      <PlayPage />
    </MemoryRouter>,
  );

beforeEach(async () => {
  vi.restoreAllMocks();
  await db.games.clear();
  localStorage.clear();
  vi.stubGlobal('Worker', class {});
  analyse.mockClear();
  vi.mocked(saveToLibrary).mockClear();
  // The bot's chance moves off: it plays the engine's move.
  vi.spyOn(Math, 'random').mockReturnValue(0.99);
});

describe('playing the bot', () => {
  it('starts from the setup: level with its estimated rating, color, safety', async () => {
    renderPage();
    expect(screen.getByRole('button', { name: /חזק.*2500/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /רמה 8/ }));
    await userEvent.click(screen.getByRole('button', { name: 'שחור' }));
    await userEvent.click(screen.getByRole('button', { name: 'התחל' }));
    // The user is Black: the bot (White) opens, then it is the user's turn.
    expect(await screen.findByText(/בוט · רמה 8/)).toBeInTheDocument();
    // No "your turn" (owner's ask): the line is empty once the bot has played.
    await waitFor(() => expect(loadBotGame()?.moves).toEqual(['g1f3']));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(''));
    expect(loadBotGame()).toMatchObject({ level: 8, userColor: 'black' });
  });

  it('the bot answers, "back" undoes one move and the bot waits, a reload continues', async () => {
    saveBotGame({ ...newGame({ level: 3, color: 'white', safety: true }), moves: ['e2e4'] });
    const page = renderPage();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await waitFor(() => expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']));
    expect(analyse).toHaveBeenCalledWith(
      expect.stringContaining(' b '),
      expect.objectContaining({ priority: 'foreground', nodes: 5_000 }),
    );
    page.unmount();
    const again = renderPage(); // "reload"
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    // One move back: the bot's. Its turn again, but it waits.
    await userEvent.click(screen.getByRole('button', { name: /חזרה/ }));
    expect(loadBotGame()).toMatchObject({ moves: ['e2e4'], paused: true });
    expect(screen.getByRole('status')).toHaveTextContent('תור הבוט');
    // Back once more: the user's move.
    await userEvent.click(screen.getByRole('button', { name: /חזרה/ }));
    expect(loadBotGame()?.moves).toEqual([]);
    expect(screen.getByRole('button', { name: /חזרה/ })).toBeDisabled();
    analyse.mockClear();
    // "The bot's turn" after a step back that leaves the bot to move: it plays.
    saveBotGame({ ...loadBotGame()!, moves: ['e2e4'], paused: true });
    again.unmount();
    renderPage();
    expect(analyse).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /תור הבוט/ }));
    await waitFor(() => expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']));
  });

  it('says how the game ended, and keeps it in the library', async () => {
    // 1. f3 e5 2. g4 Qh4#: the user (White) is mated.
    saveBotGame({
      ...newGame({ level: 1, color: 'white', safety: false }),
      moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'],
    });
    renderPage();
    expect(screen.getByRole('status')).toHaveTextContent('הבוט ניצח · מט');
    expect(analyse).not.toHaveBeenCalled();
    const link = await screen.findByRole('link', { name: /לניתוח/ });
    await waitFor(() => expect(loadBotGame()?.savedGameId).toBeDefined());
    const id = loadBotGame()!.savedGameId!;
    expect(link).toHaveAttribute('href', `/game/${id}`);
    expect(await db.games.get(id)).toMatchObject({ userColor: 'white', tags: ['bot'] });
  });

  it('"settings" in the middle keeps the game, until "start" replaces it', async () => {
    saved(['e2e4', 'e7e5']);
    const page = renderPage();
    await userEvent.click(button('הגדרות'));
    expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']);
    await userEvent.click(button('חזרה למשחק'));
    expect(screen.getByText(/בוט · רמה 3/)).toBeInTheDocument();
    // Leaving the setup screen without choosing: the game is still there.
    await userEvent.click(button('הגדרות'));
    page.unmount();
    renderPage();
    expect(screen.getByText(/בוט · רמה 3/)).toBeInTheDocument();
    await userEvent.click(button('הגדרות'));
    await userEvent.click(button(/רמה 8/));
    // "Start" asks first too, like "new game".
    await userEvent.click(button('התחל'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('להתחיל משחק חדש?');
    await userEvent.click(button('ביטול'));
    expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']);
    await userEvent.click(button('התחל'));
    await userEvent.click(button('משחק חדש'));
    expect(loadBotGame()).toMatchObject({ level: 8, moves: [] });
    // Nothing was played: nothing to lose, so no question.
    await userEvent.click(button('הגדרות'));
    await userEvent.click(button(/רמה 3/));
    await userEvent.click(button('התחל'));
    expect(loadBotGame()).toMatchObject({ level: 3, moves: [] });
  });

  it('"new game" asks first, only when there is a game to lose', async () => {
    saved(['e2e4', 'e7e5']);
    renderPage();
    await userEvent.click(button('משחק חדש'));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('להתחיל משחק חדש?');
    await userEvent.click(button('ביטול'));
    expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']);
    await userEvent.click(button('משחק חדש'));
    await userEvent.click(button('משחק חדש'));
    const fresh = loadBotGame()!;
    expect(fresh).toMatchObject({ level: 3, moves: [] });
    await userEvent.click(button('משחק חדש')); // no moves yet: nothing to ask
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(loadBotGame()!.id).not.toBe(fresh.id);
  });

  it('what the user changes while the bot thinks stays after its move', async () => {
    const thinking = deferred<ReturnType<typeof answer>>();
    analyse.mockReturnValueOnce(thinking.promise);
    saved(['e2e4']);
    renderPage();
    await waitFor(() => expect(analyse).toHaveBeenCalled());
    await userEvent.click(button('בטיחות'));
    await act(async () => thinking.resolve(answer('e7e5')));
    expect(loadBotGame()).toMatchObject({ moves: ['e2e4', 'e7e5'], safety: false });
    expect(button('בטיחות')).toHaveAttribute('aria-pressed', 'false');
  });

  it('back after the end: the new ending is a game of its own', async () => {
    saved(FOOLS_MATE);
    renderPage();
    const first = (await screen.findByRole('link', { name: /לניתוח/ })).getAttribute('href');
    await userEvent.click(button('חזרה'));
    expect(screen.queryByRole('link', { name: /לניתוח/ })).not.toBeInTheDocument();
    await userEvent.click(button('חזרה'));
    analyse.mockResolvedValueOnce(answer('g8f6'));
    userPlays('e2', 'e4');
    await waitFor(() => expect(loadBotGame()?.moves).toHaveLength(4));
    await userEvent.click(button('כניעה'));
    await userEvent.click(button('כניעה'));
    const second = (await screen.findByRole('link', { name: /לניתוח/ })).getAttribute('href');
    expect(second).not.toBe(first);
    expect(await db.games.count()).toBe(2);
  });

  it('a save that comes late does not touch the game played by then', async () => {
    const saving = deferred<string>();
    vi.mocked(saveToLibrary).mockReturnValueOnce(saving.promise);
    saved(FOOLS_MATE);
    renderPage();
    await waitFor(() => expect(saveToLibrary).toHaveBeenCalled());
    await userEvent.click(button('חזרה'));
    await act(async () => saving.resolve('old-game'));
    expect(loadBotGame()?.moves).toEqual(FOOLS_MATE.slice(0, 3));
    expect(loadBotGame()?.savedGameId).toBeUndefined();
  });

  it('the engine failed: the game stays, and trying again plays on', async () => {
    analyse.mockRejectedValueOnce(new Error('engine timeout'));
    saved(['e2e4']);
    const page = renderPage();
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('המנוע לא ענה'));
    expect(loadBotGame()?.moves).toEqual(['e2e4']);
    await userEvent.click(button(/ניסיון נוסף/));
    expect(screen.getByRole('status')).not.toHaveTextContent('המנוע לא ענה');
    await waitFor(() => expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']));
    page.unmount();
  });

  it('giving up: asks, then a loss that goes to the library', async () => {
    saved(['e2e4', 'e7e5']);
    renderPage();
    await userEvent.click(button('כניעה'));
    await userEvent.click(button('ביטול'));
    expect(screen.getByRole('status')).toHaveTextContent('');
    await userEvent.click(button('כניעה'));
    await userEvent.click(button('כניעה'));
    expect(screen.getByRole('status')).toHaveTextContent('הבוט ניצח · כניעה');
    await waitFor(() => expect(loadBotGame()?.savedGameId).toBeDefined());
    expect(await db.games.get(loadBotGame()!.savedGameId!)).toMatchObject({
      result: '0-1',
      userColor: 'white',
    });
    expect(button('כניעה')).toBeDisabled();
  });
});

describe('the clock', () => {
  const clock = (left: number[], since: number) => ({ initialMs: 300_000, left, since });

  it("closed in the bot's turn: no win on time, the bot plays on", async () => {
    saved(['e2e4'], { clock: clock([290_000], Date.now() - HOUR) });
    renderPage();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await waitFor(() => expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']));
    expect(loadBotGame()?.clock?.left[1]).toBeGreaterThan(290_000);
  });

  it("closed in the user's turn: the time kept running; back gives a game to play", async () => {
    saved(['e2e4', 'e7e5'], { clock: clock([290_000, 280_000], Date.now() - HOUR) });
    renderPage();
    expect(screen.getByRole('status')).toHaveTextContent('הבוט ניצח · הזמן נגמר');
    await userEvent.click(button('חזרה'));
    expect(screen.getByRole('status')).toHaveTextContent('תור הבוט');
    expect(screen.getByText(/4:50/)).toBeInTheDocument();
    expect(loadBotGame()).toMatchObject({ moves: ['e2e4'], clock: { left: [290_000] } });
  });

  it('a hidden page: the bot stops, and starts again when it is shown', async () => {
    saved(['e2e4'], { clock: clock([290_000], Date.now()) });
    renderPage();
    setHidden(true);
    // Long after the bot's whole time, the page is shown again.
    const later = Date.now() + HOUR;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await new Promise((r) => setTimeout(r, 700)); // more than the bot's pause before a move
    expect(analyse).not.toHaveBeenCalled();
    setHidden(false);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await waitFor(() => expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']));
    expect(loadBotGame()?.clock?.flag).toBeUndefined();
  });

  it('the time runs out while the page is open', async () => {
    saved(['e2e4', 'e7e5'], { clock: clock([300, 280_000], Date.now()) });
    renderPage();
    expect(screen.getByRole('status')).toHaveTextContent('');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('הזמן נגמר'));
  });

  it('ticks without drawing the whole page again', async () => {
    saved(['e2e4', 'e7e5'], { clock: clock([290_500, 280_000], Date.now()) });
    renderPage();
    await screen.findByText(/4:50/);
    await act(async () => {}); // the profile is read
    await new Promise((r) => setTimeout(r, 50));
    vi.mocked(isCheck).mockClear();
    await screen.findByText(/4:49/, undefined, { timeout: 2_000 });
    expect(isCheck).not.toHaveBeenCalled(); // called once in every render of the page
  });
});
