import 'fake-indexeddb/auto';
import { ChessCoachDb } from '../../db/db';
import { clearAllData } from '../storage/clearAll';
import { MAX_PLACES, placeOf, savePlace } from './places';

const place = (id: string, cursor = 'n1') => ({ id, cursor, summarySeen: [] });

beforeEach(() => localStorage.clear());

describe('the place in each game', () => {
  it('keeps the last place of each game, for the games opened last', () => {
    savePlace(place('old'));
    savePlace(place('g', 'n1'));
    savePlace({ id: 'g', cursor: 'n7', summarySeen: ['balanced'] });
    expect(placeOf('g')).toEqual({ id: 'g', cursor: 'n7', summarySeen: ['balanced'] });
    expect(placeOf('old')).toBeDefined();
    for (let i = 1; i < MAX_PLACES; i++) savePlace(place(`g${i}`));
    expect(placeOf('old')).toBeUndefined();
    expect(placeOf('g1')).toBeDefined();
  });

  it('starts over from broken data', () => {
    savePlace(place('g'));
    const key = Object.keys(localStorage)[0]!;
    for (const broken of ['{', '5', '[null,{"id":"g"}]']) {
      localStorage.setItem(key, broken);
      expect(placeOf('g')).toBeUndefined();
    }
    savePlace(place('g'));
    expect(placeOf('g')).toBeDefined();
  });

  it('"delete all data" forgets the places too', async () => {
    savePlace(place('g'));
    await clearAllData({ database: new ChessCoachDb('places-test') });
    expect(placeOf('g')).toBeUndefined();
  });
});
