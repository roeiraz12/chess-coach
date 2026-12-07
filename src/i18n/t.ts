import he from './he.json';

/** Every UI string lives in he.json. The key type comes from the file, so a typo is a TS error. */
export type StringKey = keyof typeof he;

/**
 * Returns the Hebrew string for `key`, replacing `{name}` placeholders with `params`.
 * Example: t('page.comingIn', { stage: 'A1' }) → "ייבנה בשלב A1"
 */
export function t(key: StringKey, params?: Record<string, string | number>): string {
  const text: string = he[key];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}
