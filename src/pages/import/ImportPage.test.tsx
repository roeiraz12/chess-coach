import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { db, getProfile, liveGames, saveProfile } from '../../db/db';
import { AppRoutes } from '../../app/routes';

const fixtures = import.meta.glob<string>('../../../fixtures/games/*.pgn', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const read = (name: string) => fixtures[`../../../fixtures/games/${name}`]!;

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await Promise.all([db.games.clear(), db.settings.clear(), db.importBatches.clear()]);
});

async function paste(label: string, text: string) {
  const box = await screen.findByLabelText(label);
  await userEvent.click(box);
  await userEvent.paste(text);
}

describe('import one game', () => {
  it('imports a pasted game and opens it', async () => {
    await saveProfile({ chessUsername: 'coach_tester' });
    renderAt('/import');
    await paste('הדבק כאן PGN של משחק', read('chesscom-single.pgn'));
    await userEvent.click(screen.getByRole('button', { name: 'ייבא' }));
    // The game screen opens: the player rows show both names.
    // The game screen is a lazy chunk (chessground): allow time for it to load.
    expect(await screen.findByText('opponent_one', {}, { timeout: 5000 })).toBeInTheDocument();
    const [game] = await liveGames();
    expect(game!.userColor).toBe('white');
  });

  it('shows an illegal move with its number', async () => {
    renderAt('/import');
    await paste('הדבק כאן PGN של משחק', read('illegal-move.pgn'));
    await userEvent.click(screen.getByRole('button', { name: 'ייבא' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('מסע לא חוקי');
    expect(alert).toHaveTextContent('7. Nxe5');
  });

  it('says so when saving failed, and can try again', async () => {
    const failed = vi.spyOn(db.importBatches, 'add').mockRejectedValueOnce(new Error('closed'));
    renderAt('/import');
    await paste('הדבק כאן PGN של משחק', read('chesscom-single.pgn'));
    await userEvent.click(screen.getByRole('button', { name: 'ייבא' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('הייבוא לא הצליח');
    expect(screen.getByRole('button', { name: 'ייבא' })).toBeEnabled();
    failed.mockRestore();
  });

  it('shows a summary when several games are pasted', async () => {
    renderAt('/import');
    await paste('הדבק כאן PGN של משחק', read('multi.pgn'));
    await userEvent.click(screen.getByRole('button', { name: 'ייבא' }));
    expect(await screen.findByText(/3 משחקים/)).toBeInTheDocument();
    expect(screen.getByText(/שם המשתמש שלך הוא/)).toBeInTheDocument();
  });
});

describe('import many games (wizard)', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** A pretend api.chess.com: one month holding the three test games. */
  function fakeChesscom(status = 200) {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      if (status !== 200) return new Response('', { status });
      if (url.endsWith('/archives')) {
        return Response.json({ archives: [url.replace('archives', '2026/11')] });
      }
      const games = read('multi.pgn')
        .split(/\n(?=\[Event )/)
        .map((pgn, i) => ({ pgn, end_time: 100 + i, time_control: '600', rules: 'chess' }));
      return Response.json({ games });
    });
    return asked;
  }

  it('imports the latest games straight from Chess.com', async () => {
    const asked = fakeChesscom();
    renderAt('/import/many');
    await userEvent.type(await screen.findByLabelText('שם המשתמש שלך ב-Chess.com'), 'Coach_Tester');
    // 50 is chosen and recommended; the line says how long the analysis will take.
    expect(screen.getByRole('button', { name: /50/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/כ-50 דקות ניתוח/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '25' }));
    expect(screen.getByText(/כ-25 דקות ניתוח/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'ייבא מ-Chess.com' }));
    expect(await screen.findByText(/סיכום/)).toHaveTextContent('3 משחקים');
    expect(screen.getByText('יובאו').nextSibling).toHaveTextContent('3');
    expect(asked[0]).toBe('https://api.chess.com/pub/player/coach_tester/games/archives');
    const games = await liveGames();
    expect(games.every((g) => g.source === 'chesscom')).toBe(true);
  });

  it('a database error is not "no connection", and deleted games stay deleted', async () => {
    fakeChesscom();
    await saveProfile({ chessUsername: 'Coach_Tester' });
    const full = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    const failed = vi.spyOn(db.importBatches, 'add').mockRejectedValueOnce(full);
    renderAt('/import/many');
    await userEvent.click(await screen.findByRole('button', { name: 'ייבא מ-Chess.com' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('אין מספיק מקום');
    failed.mockRestore();

    await userEvent.click(screen.getByRole('button', { name: 'ייבא מ-Chess.com' }));
    await userEvent.click(await screen.findByRole('button', { name: 'ייבוא נוסף' }));
    // Only one game in the file has a link: deleted, it is skipped already when fetching (4.10).
    const game = (await liveGames()).find((g) => g.platformGameUrl);
    await db.games.update(game!.id, { deletedAt: '2026-12-20T00:00:00.000Z' });
    await userEvent.click(await screen.findByRole('button', { name: 'ייבא מ-Chess.com' }));
    expect(await screen.findByText(/סיכום/)).toHaveTextContent('2 משחקים');
    expect(await liveGames()).toHaveLength(2);
    expect((await db.games.get(game!.id))?.deletedAt).toBeTruthy();
  });

  it('says when there is no such player, and keeps the saved name', async () => {
    fakeChesscom(404);
    await saveProfile({ chessUsername: 'Coach_Tester' });
    renderAt('/import/many');
    const name = await screen.findByLabelText('שם המשתמש שלך ב-Chess.com');
    await userEvent.clear(name);
    await userEvent.type(name, 'nobody_typo');
    await userEvent.click(screen.getByRole('button', { name: 'ייבא מ-Chess.com' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('לא נמצא');
    expect((await getProfile()).chessUsername).toBe('Coach_Tester');
  });

  it('looking up another player does not replace the saved name', async () => {
    fakeChesscom();
    await saveProfile({ chessUsername: 'me_myself' });
    renderAt('/import/many');
    const name = await screen.findByLabelText('שם המשתמש שלך ב-Chess.com');
    await userEvent.clear(name);
    await userEvent.type(name, 'Coach_Tester');
    await userEvent.click(screen.getByRole('button', { name: 'ייבא מ-Chess.com' }));
    expect(await screen.findByText(/סיכום/)).toHaveTextContent('3 משחקים');
    expect((await getProfile()).chessUsername).toBe('me_myself');
  });

  it('still takes a PGN file, with every time control in it', async () => {
    const { settings } = await getProfile();
    await saveProfile({
      settings: { ...settings, importDefaults: { ...settings.importDefaults, speeds: ['daily'] } },
    });
    renderAt('/import/many');
    await userEvent.click(await screen.findByRole('button', { name: 'יש לי קובץ PGN' }));
    const file = new File([read('multi.pgn')], 'month.pgn', { type: '' });
    await userEvent.upload(screen.getByLabelText('בחר קובץ'), file);
    expect(await screen.findByText(/3 משחקים/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ייבא' }));
    expect(await screen.findByText(/סיכום/)).toHaveTextContent('3 משחקים');
    await waitFor(async () => expect(await db.importBatches.count()).toBe(1));
    expect((await db.importBatches.toArray())[0]!.counts.imported).toBe(3);
  });
});
