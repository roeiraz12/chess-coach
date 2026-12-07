import { t } from './t';
import he from './he.json';

describe('t()', () => {
  it('returns the Hebrew string', () => {
    expect(t('nav.home')).toBe('בית');
  });

  it('fills placeholders', () => {
    expect(t('page.comingIn', { stage: 'A1' })).toBe('ייבנה בשלב A1');
  });

  it('keeps an unknown placeholder as is', () => {
    expect(t('page.comingIn', {})).toBe('ייבנה בשלב {stage}');
  });

  it('has no empty strings', () => {
    for (const [key, value] of Object.entries(he)) expect(value, key).not.toBe('');
  });
});
