import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { newGame, saveBotGame, loadBotGame } from '../../services/bot/game';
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

const renderPage = () =>
  render(
    <MemoryRouter>
      <PlayPage />
    </MemoryRouter>,
  );

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('Worker', class {});
  analyse.mockClear();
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
    expect(screen.getByRole('status')).toHaveTextContent('הבוט חושב');
    await waitFor(() => expect(loadBotGame()?.moves).toEqual(['e2e4', 'e7e5']));
    expect(analyse).toHaveBeenCalledWith(
      expect.stringContaining(' b '),
      expect.objectContaining({ priority: 'foreground', nodes: 5_000 }),
    );
    page.unmount();
    const again = renderPage(); // "reload"
    expect(screen.getByRole('status')).not.toHaveTextContent('הבוט חושב');
    // One move back: the bot's. Its turn again, but it waits.
    await userEvent.click(screen.getByRole('button', { name: /חזרה/ }));
    expect(loadBotGame()).toMatchObject({ moves: ['e2e4'], paused: true });
    expect(screen.getByRole('status')).not.toHaveTextContent('הבוט חושב');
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
    const id = loadBotGame()!.savedGameId!;
    expect(link).toHaveAttribute('href', `/game/${id}`);
    expect(await db.games.get(id)).toMatchObject({ userColor: 'white', tags: ['bot'] });
  });

  it('"settings" goes back to the setup, "new game" starts over', async () => {
    saveBotGame({
      ...newGame({ level: 5, color: 'white', safety: true }),
      moves: ['e2e4', 'e7e5'],
    });
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'משחק חדש' }));
    expect(loadBotGame()).toMatchObject({ level: 5, moves: [] });
    await userEvent.click(screen.getByRole('button', { name: /הגדרות/ }));
    expect(screen.getByRole('button', { name: 'התחל' })).toBeInTheDocument();
  });
});
