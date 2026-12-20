import glossary from './glossary.json';

/**
 * The glossary (spec appendix C, extended in A4): one file of chess terms, Hebrew and English,
 * shared by the UI and later by the LLM layer (A8), so the terms stay the same everywhere.
 */
export type Term = keyof typeof glossary;

/** The Hebrew term. */
export const term = (key: Term): string => glossary[key].he;

export const isTerm = (key: string): key is Term => key in glossary;
