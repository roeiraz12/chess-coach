import type { ReactNode } from 'react';

const LRI = '⁦';
const PDI = '⁩';

/**
 * A chess token (move, square, evaluation) inside Hebrew text: always left-to-right (lesson 3).
 * Both the <bdi dir="ltr"> element and the LRI…PDI characters, so it also holds when the text
 * is copied out of the page.
 */
export function ChessToken({ children }: { children: string }): ReactNode {
  return <bdi dir="ltr">{LRI + children + PDI}</bdi>;
}
