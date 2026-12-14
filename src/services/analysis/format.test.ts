import { describe, expect, it } from 'vitest';
import { evalText } from './format';

describe('evalText', () => {
  it('writes pawns with a sign, from White’s point of view', () => {
    expect(evalText({ kind: 'cp', value: 34 })).toBe('+0.3');
    expect(evalText({ kind: 'cp', value: -120 })).toBe('−1.2');
    expect(evalText({ kind: 'cp', value: 3 })).toBe('0.0');
  });

  it('writes mates', () => {
    expect(evalText({ kind: 'mate', value: 3 })).toBe('#3');
    expect(evalText({ kind: 'mate', value: -2 })).toBe('#−2');
    expect(evalText({ kind: 'mate', value: 0 })).toBe('#');
  });
});
