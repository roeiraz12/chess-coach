import 'fake-indexeddb/auto';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { db } from '../../db/db';
import { TRANSFER_FORMAT } from '../../services/transfer/transfer';
import { TransferPage } from './TransferPage';

beforeEach(async () => {
  await Promise.all([db.games.clear(), db.analyses.clear(), db.jobs.clear()]);
});

function renderPage() {
  render(
    <MemoryRouter>
      <TransferPage />
    </MemoryRouter>,
  );
}

describe('transfer page', () => {
  it('loads a transfer file and says what was added', async () => {
    renderPage();
    const game = {
      id: 'g1',
      pgnOriginal: '1. e4 *',
      pgnHash: 'h1',
      source: 'chesscom',
      platform: 'chess.com',
      white: 'a',
      black: 'b',
      result: '*',
      date: null,
      speed: 'blitz',
      variant: 'standard',
      excludedFromStats: false,
      tags: [],
      ownerId: null,
      createdAt: '',
      updatedAt: '',
      deletedAt: null,
    };
    const text = JSON.stringify({
      format: TRANSFER_FORMAT,
      version: 1,
      games: [game],
      analyses: [],
    });
    await userEvent.upload(screen.getByLabelText('טעינת קובץ'), new File([text], 'x.json'));
    expect(await screen.findByText('נוספו 1 משחקים · 0 כבר היו · 0 ניתוחים')).toBeInTheDocument();
    expect(await db.games.count()).toBe(1);
  });

  it('says so when the file is not a transfer file', async () => {
    renderPage();
    await userEvent.upload(screen.getByLabelText('טעינת קובץ'), new File(['1. e4 *'], 'x.pgn'));
    expect(await screen.findByRole('alert')).toHaveTextContent('זה לא קובץ העברה');
  });

  it('exports the library as a file', async () => {
    const created: Blob[] = [];
    URL.createObjectURL = (b: Blob) => (created.push(b), 'blob:x');
    URL.revokeObjectURL = () => {};
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'ייצוא לקובץ' }));
    expect(await screen.findByText(/נשמרו 0 משחקים/)).toBeInTheDocument();
    expect(JSON.parse(await created[0]!.text()).format).toBe(TRANSFER_FORMAT);
  });
});
