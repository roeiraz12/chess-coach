import 'fake-indexeddb/auto';
import { ChessCoachDb, saveProfile } from '../../db/db';
import { clearAllData, reloadOnReset, RESET_KEY } from './clearAll';

describe('clearAllData', () => {
  it('empties every table and the app keys, and keeps other sites’ keys', async () => {
    const database = new ChessCoachDb('clear-all-test');
    await saveProfile({ chessUsername: 'Coach_Tester' }, database);
    await database.jobs.put({
      id: 'g:fast',
      gameId: 'g',
      profile: 'fast',
      status: 'queued',
      priority: 1,
      kind: 'full',
      queuedAt: '',
      attempts: 0,
    });
    localStorage.setItem('chess-coach:queue-paused', '1');
    localStorage.setItem('other-app', 'keep');
    const order: string[] = [];

    await clearAllData({
      database,
      beforeClear: async () => {
        order.push(`signal sent: ${localStorage.getItem(RESET_KEY) !== null}`);
      },
    });

    expect(order).toEqual(['signal sent: true']);
    for (const table of database.tables) expect(await table.count()).toBe(0);
    expect(localStorage.getItem('chess-coach:queue-paused')).toBeNull();
    expect(localStorage.getItem(RESET_KEY)).toBeNull();
    expect(localStorage.getItem('other-app')).toBe('keep');
  });

  it('reloads another window when it hears the reset', () => {
    const reload = vi.fn();
    const stop = reloadOnReset(reload);
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'chess-coach:last-game', newValue: 'x' }),
    );
    window.dispatchEvent(new StorageEvent('storage', { key: RESET_KEY, newValue: '1' }));
    stop();
    window.dispatchEvent(new StorageEvent('storage', { key: RESET_KEY, newValue: '2' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
});
