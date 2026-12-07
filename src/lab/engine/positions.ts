/**
 * Fixed test material for the engine bench. Never change these once results are recorded:
 * results from different devices are only comparable on the same positions.
 */

/** 10 positions for the nodes-per-second test: opening, middlegame, endgame. */
export const BENCH_POSITIONS: { name: string; fen: string }[] = [
  { name: 'start', fen: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' },
  {
    name: 'italian',
    fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
  },
  {
    name: 'caro-advance',
    fen: 'rnbqkbnr/pp2pppp/2p5/3pP3/3P4/8/PPP2PPP/RNBQKBNR b KQkq - 0 3',
  },
  {
    name: 'kiwipete',
    fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
  },
  {
    name: 'middlegame-1',
    fen: 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
  },
  {
    name: 'middlegame-2',
    fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
  },
  {
    name: 'middlegame-3',
    fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
  },
  { name: 'rook-endgame', fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1' },
  { name: 'rook-pawns', fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1' },
  { name: 'king-pawn', fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1' },
];

/**
 * The game used to time "analyse a whole game": Kasparov–Topalov, Wijk aan Zee 1999
 * (44 moves, 87 plies — close to the 40-move game in the spec's performance budget).
 */
export const BENCH_GAME_PGN = `[Event "Hoogovens"]
[Site "Wijk aan Zee NED"]
[Date "1999.01.20"]
[White "Garry Kasparov"]
[Black "Veselin Topalov"]
[Result "1-0"]

1. e4 d6 2. d4 Nf6 3. Nc3 g6 4. Be3 Bg7 5. Qd2 c6 6. f3 b5 7. Nge2 Nbd7 8. Bh6 Bxh6
9. Qxh6 Bb7 10. a3 e5 11. O-O-O Qe7 12. Kb1 a6 13. Nc1 O-O-O 14. Nb3 exd4 15. Rxd4 c5
16. Rd1 Nb6 17. g3 Kb8 18. Na5 Ba8 19. Bh3 d5 20. Qf4+ Ka7 21. Rhe1 d4 22. Nd5 Nbxd5
23. exd5 Qd6 24. Rxd4 cxd4 25. Re7+ Kb6 26. Qxd4+ Kxa5 27. b4+ Ka4 28. Qc3 Qxd5
29. Ra7 Bb7 30. Rxb7 Qc4 31. Qxf6 Kxa3 32. Qxa6+ Kxb4 33. c3+ Kxc3 34. Qa1+ Kd2
35. Qb2+ Kd1 36. Bf1 Rd2 37. Rd7 Rxd7 38. Bxc4 bxc4 39. Qxh8 Rd3 40. Qa8 c3 41. Qa4+ Ke1
42. f4 f5 43. Kc1 Rd2 44. Qa7 1-0
`;

/** Pass 2 (MultiPV 3) runs on "critical" positions. In the bench these are fixed: every 10th ply. */
export function benchCriticalPlies(positionCount: number): number[] {
  const plies: number[] = [];
  for (let ply = 10; ply < positionCount; ply += 10) plies.push(ply);
  return plies;
}

/** Candidate node counts for the Fast level (the user chooses after seeing the numbers). */
export const FAST_CANDIDATES = [50_000, 100_000, 200_000, 400_000];
