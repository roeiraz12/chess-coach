import { kingMarksOf, kingSquares } from './kingMarks';

// Fool's mate: white is mated.
const FOOLS_MATE = 'rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3';
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

describe('kingMarksOf', () => {
  it('crown for the winner, # for the mated king', () => {
    expect(kingMarksOf(FOOLS_MATE, '0-1')).toEqual({ black: 'winner', white: 'mate' });
  });
  it('a flag when the loser was not mated (resignation or time)', () => {
    expect(kingMarksOf(START, '1-0')).toEqual({ white: 'winner', black: 'resign' });
  });
  it('½ on both kings in a draw', () => {
    expect(kingMarksOf(START, '1/2-1/2')).toEqual({ white: 'draw', black: 'draw' });
  });
  it('nothing while the result is open', () => {
    expect(kingMarksOf(START, '*')).toBeUndefined();
  });
});

describe('kingSquares', () => {
  it('finds both kings', () => {
    expect(kingSquares(FOOLS_MATE)).toEqual({ white: 'e1', black: 'e8' });
    expect(kingSquares('6k1/8/8/8/8/8/8/K7 w - - 0 1')).toEqual({ white: 'a1', black: 'g8' });
  });
  it('nothing for a broken FEN', () => {
    expect(kingSquares('not a fen')).toEqual({});
  });
});
