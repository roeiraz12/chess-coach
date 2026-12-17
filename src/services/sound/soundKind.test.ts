import { isOneStepForward, soundKindOf } from './soundKind';
import { playSound, unlockSound } from './play';

describe('soundKindOf', () => {
  it.each([
    ['e4', 'move'],
    ['Nf3', 'move'],
    ['exd5', 'capture'],
    ['Bxf7+', 'check'],
    ['Qh5+', 'check'],
    ['O-O', 'castle'],
    ['O-O-O', 'castle'],
    ['O-O+', 'check'],
    ['e8=Q', 'promote'],
    ['dxe8=N', 'promote'],
    ['Qxf7#', 'mate'],
    ['e8=Q#', 'mate'],
  ] as const)('%s → %s', (san, kind) => {
    expect(soundKindOf(san)).toBe(kind);
  });
});

describe('isOneStepForward', () => {
  const node = { id: 'b', parentId: 'a', san: 'e4' };
  it('plays on the child of the node shown before', () => {
    expect(isOneStepForward('a', node)).toBe(true);
  });
  it('is silent on the first render, on jumps and going back', () => {
    expect(isOneStepForward(null, node)).toBe(false);
    expect(isOneStepForward('x', node)).toBe(false);
    expect(isOneStepForward('c', { id: 'b', parentId: 'a', san: 'e4' })).toBe(false);
  });
  it('is silent at the root', () => {
    expect(isOneStepForward('a', { id: 'r', parentId: 'a', san: '' })).toBe(false);
  });
});

describe('playSound', () => {
  it('fails silently without Web Audio', () => {
    expect(() => {
      unlockSound();
      playSound('mate');
    }).not.toThrow();
  });
});
