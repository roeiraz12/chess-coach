import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { db, liveGames, saveProfile } from '../../db/db';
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

  it('shows a summary when several games are pasted', async () => {
    renderAt('/import');
    await paste('הדבק כאן PGN של משחק', read('multi.pgn'));
    await userEvent.click(screen.getByRole('button', { name: 'ייבא' }));
    expect(await screen.findByText(/3 משחקים/)).toBeInTheDocument();
    expect(screen.getByText(/שם המשתמש שלך הוא/)).toBeInTheDocument();
  });
});

describe('import many games (wizard)', () => {
  it('goes settings → links → upload → summary', async () => {
    renderAt('/import/many');
    await userEvent.type(await screen.findByLabelText('שם המשתמש שלך ב-Chess.com'), 'Coach_Tester');
    // The test games are from November 2026.
    fireEvent.change(screen.getByLabelText('מחודש'), { target: { value: '2026-11' } });
    fireEvent.change(screen.getByLabelText('עד חודש'), { target: { value: '2026-11' } });
    await userEvent.click(screen.getByRole('button', { name: 'הבא' }));

    const open = await screen.findAllByRole('link', { name: 'הורד לתיקיית ההורדות' });
    expect(open[0]!.getAttribute('href')).toMatch(
      /^https:\/\/api\.chess\.com\/pub\/player\/coach_tester\/games\/\d{4}\/\d{2}\/pgn$/,
    );
    await userEvent.click(screen.getByRole('button', { name: 'הבא' }));

    // Step 3: choose the downloaded file; a card shows the months and the games found.
    const file = new File([read('multi.pgn')], 'month.pgn', { type: '' });
    await userEvent.upload(screen.getByLabelText('בחר קובץ'), file);
    expect(await screen.findByText('נובמבר 2026')).toBeInTheDocument();
    expect(screen.getByText(/3 משחקים/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'ייבא' }));
    expect(await screen.findByText(/סיכום/)).toHaveTextContent('3 משחקים');
    expect(screen.getByText('יובאו').nextSibling).toHaveTextContent('3');
    await waitFor(async () => expect(await db.importBatches.count()).toBe(1));
  });
});
