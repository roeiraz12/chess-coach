/**
 * The data model (spec section 13), as TypeScript types. This file IS the documentation of the
 * model: there is no separate document to keep in sync (spec 17.8).
 *
 * Decisions from the mockup that change the model (prototype/LESSONS.md):
 *  - lesson 8:  an explanation is a list of short sentences, not one string (ExplanationCache)
 *  - lesson 10: a free variation in analysis is thrown away on exit — it is not stored
 *  - lesson 20: until sync (A7) devices exchange an export file (ExportBundle)
 *  - lesson 24: "skipped" is a review result, and a practice session can be resumed (TrainingSession)
 *  - lesson 27: a third code-detected threat: a fork in one move ('fork-in-one')
 *  - lesson 31: no self-review before the engine — no fields for it
 *
 * Stored in IndexedDB since A1 (src/db/db.ts). pgnHash and the UUIDv5 namespace: src/services/pgn/hash.ts.
 */

// ---------- conventions (13.1) ----------

export type Id = string; // UUID
export type IsoDate = string; // UTC, ISO-8601
export type Uci = string; // "e2e4", "e7e8q"
export type San = string;
/** FEN without the move counters: the same position reached in different games has the same key. */
export type PositionKey = string;
export type Color = 'white' | 'black';

/** Every record that will sync in A7. */
export interface SyncMeta {
  ownerId: Id | null; // null until the user signs in
  createdAt: IsoDate;
  updatedAt: IsoDate;
  deletedAt: IsoDate | null; // soft delete
}

/** Engine evaluation, always from White's point of view. */
export interface Eval {
  kind: 'cp' | 'mate';
  value: number;
}

export type AnalysisProfile = 'fast' | 'balanced' | 'deep';
export type GamePhase = 'opening' | 'middlegame' | 'endgame';

/** Pinned engine identity, stored with every analysis (8.1). */
export interface EngineId {
  name: 'stockfish';
  version: string; // "19.0.1"
  build: 'lite-single' | 'single' | 'lite' | 'full';
  nnueNet: string; // e.g. "nn-61e7af4bb97d.nnue"
}

// ---------- user ----------

export type MoveNotation = 'figurine' | 'san';

/** Synced settings. Defaults: figurine notation and inaccuracies shown (lesson 6), Balanced. */
export interface UserSettings {
  moveNotation: MoveNotation;
  showInaccuracies: boolean;
  analysisProfile: AnalysisProfile;
  boardTheme: string;
  pieceSet: string;
  sounds: boolean;
  pieceSafety: boolean;
  importDefaults: ImportFilters;
  /** Exercises a day in the daily review (A4.3): 5, 10 or 20. Missing in older records = 5. */
  dailyLimit?: 5 | 10 | 20;
  /** Finished games against the bot go to the library (A5). Missing in older records = yes. */
  saveBotGames?: boolean;
  /** The player profile counts games against the bot too (A6). Missing = no. */
  profileIncludesBots?: boolean;
}

export interface UserProfile extends SyncMeta {
  id: Id;
  authProviderRef?: string;
  displayName?: string;
  email?: string;
  avatarUrl?: string;
  chessUsernames: { platform: 'chess.com'; username: string }[];
  ratingEstimate?: number;
  settings: UserSettings;
}

/**
 * The one local settings record until sign-in (A7) brings a UserProfile.
 * Stored in the `settings` table under the fixed id 'me'.
 */
export interface LocalProfile {
  id: 'me';
  chessUsername: string | null; // Chess.com; decides userColor of imported games
  settings: UserSettings;
  updatedAt: IsoDate;
}

/** Per-device settings: never synced, like the analysis queue. */
export interface DeviceSettings {
  engineHashMb: number;
  backgroundAnalysis: { enabled: boolean; limitToLastN: number | null };
}

// ---------- games ----------

export type Speed = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily' | 'unknown';
export type ExclusionReason = 'variant' | 'aborted' | 'too-short' | 'filtered';
export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface Game extends SyncMeta {
  id: Id; // UUIDv5(pgnHash): the same game gets the same id on every device
  pgnOriginal: string; // never changes
  pgnHash: string;
  source: 'paste' | 'file' | 'chesscom' | 'manual';
  platform: 'chess.com' | 'lichess' | 'otb' | 'other';
  platformGameUrl?: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  userColor: Color | null;
  result: GameResult;
  termination?: string;
  date: IsoDate | null;
  timeControl?: string; // as in the PGN, e.g. "180+2"
  speed: Speed;
  variant: 'standard' | 'chess960' | 'other';
  startFen?: string;
  eco?: string;
  openingName?: string;
  bookExitPly?: number;
  /** When the user last opened the game: the daily review takes new mistakes from these (A4.3). */
  openedAt?: IsoDate;
  /** Accuracy of each side from the last finished analysis (A3), for the library row. */
  accuracy?: { white?: number; black?: number };
  excludedFromStats: boolean;
  exclusionReason?: ExclusionReason;
  importBatchId?: Id;
  tags: string[];
  notes?: string;
}

export interface MoveNode {
  id: Id;
  parentId: Id | null;
  ply: number;
  san: San;
  uci: Uci;
  comment?: string;
  nags: number[];
  clockMs?: number; // from %clk
  source: 'original' | 'user' | 'engine';
  createdAt: IsoDate;
}

/** One move tree per game. Holds only variations the user saved on purpose (A5). */
export interface MoveTree {
  gameId: Id;
  nodes: MoveNode[];
}

// ---------- analysis ----------

export type Classification =
  'book' | 'best' | 'excellent' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

export type TacticalTheme =
  | 'hanging-piece'
  | 'fork'
  | 'pin'
  | 'skewer'
  | 'discovered-attack'
  | 'back-rank-mate'
  | 'mate-threat'
  | 'missed-capture'
  | 'missed-mate'
  /** A mate on the board within a few moves: as the theme of an opportunity (11.2). */
  | 'mate';

/** Threats found by move generation in code, without an extra engine search (6.4, lesson 27). */
export type ThreatKind = 'mate-in-one' | 'hanging-capture' | 'fork-in-one';

export type OpeningPrincipleFlag =
  'early-queen' | 'same-piece-twice' | 'no-castle-by-12' | 'king-pawn-moves';

/** 11.2: was there a tactical chance (attack) or a threat to stop (defense), and was it found. */
export interface Opportunity {
  kind: 'attack' | 'defense';
  theme: TacticalTheme | ThreatKind;
  found: boolean;
}

export interface EngineLine {
  uciMoves: Uci[];
  eval: Eval;
}

export interface MoveAnalysis {
  ply: number;
  nodeId: Id;
  positionKey: PositionKey;
  isUserMove: boolean;
  playedUci: Uci;
  bestUci: Uci;
  bestLineUci: Uci[]; // pass-1 line: lets tags be recomputed without the engine
  evalBefore: Eval;
  evalAfter: Eval;
  winPctBefore: number;
  winPctAfter: number;
  /** Filled by classification in A3; absent in A2. */
  moveAccuracy?: number;
  classification?: Classification;
  isBook: boolean;
  isOnlyMove: boolean;
  /** A won position let go: a mark on top of the grade (A3.1, like Lichess's grades). */
  isMissedWin?: boolean;
  tags: TacticalTheme[];
  openingPrincipleFlags: OpeningPrincipleFlag[];
  opportunities: Opportunity[];
  phase?: GamePhase; // A3
  underTimePressure: boolean | null; // null without clock times
  lines?: EngineLine[]; // critical positions only (MultiPV 3)
  depth: number;
  nodes: number;
  timeSpentMs?: number;
  /** On the time chart (A3.2): a rushed mistake, or a long think that still went wrong. */
  timeMark?: 'rushed' | 'long';
  explanationStatus: 'none' | 'template' | 'llm';
}

/**
 * Engine result for one main-line position (A2): ply 0 is the start position.
 * Saved after every position, so an analysis resumes where it stopped. The board reads it
 * directly (eval bar, blue arrow); `moves` is derived from consecutive positions.
 */
export interface PositionEval {
  ply: number;
  /** null when the game is over in this position (mate or stalemate): no engine search. */
  bestUci: Uci | null;
  lineUci: Uci[];
  eval: Eval; // a delivered mate is { kind: 'mate', value: 0 }; winPct says who won
  winPct: number; // White's win%, 0–100
  depth: number;
  /** Pass 2 (MultiPV 3), only before critical moves. */
  lines?: EngineLine[];
  /**
   * The opponent's threat by the engine (A4.1): their best move if it were their turn (a null
   * move), only before the user's mistakes and blunders that have no threat found in code.
   */
  threat?: { uci: Uci; eval: Eval };
}

export interface SideCounts {
  blunders: number;
  mistakes: number;
  inaccuracies: number;
  missedWins: number;
}

export interface GameAnalysis extends SyncMeta {
  id: Id; // UUIDv5(gameId + profile + engine build + NNUE net)
  gameId: Id;
  engine: EngineId;
  profile: AnalysisProfile;
  nodesPerPosition: number;
  multiPv: number;
  algorithmVersion: number;
  /** 'partial': stopped midway, continues from lastAnalyzedPly. Queue state lives in AnalysisJob. */
  status: 'partial' | 'complete' | 'failed';
  lastAnalyzedPly: number;
  positions: PositionEval[];
  moves: MoveAnalysis[];
  finalLineUci: Uci[]; // engine line after the last move; empty after mate or stalemate
  accuracyWhite?: number;
  accuracyBlack?: number;
  counts: { white: SideCounts; black: SideCounts };
  keyMomentPlies: number[];
  goodMomentPlies: number[];
}

/** The user's moves in one part of the game, or with / without time pressure (A6, 11.4.2). */
export interface MoveTally {
  moves: number;
  /** Mistakes and blunders. */
  mistakes: number;
  /** Inaccuracies and worse. */
  errors: number;
}

/**
 * What the player profile (spec 11, A6) needs from one complete analysis, kept small so the
 * profile reads hundreds of games quickly. Derived from the GameAnalysis without the engine,
 * written when an analysis completes or is graded again. One per analysis (same id).
 * Local to the device: built again from the analyses, so it is never synced or exported.
 */
export interface GameStats {
  id: Id; // the GameAnalysis id
  gameId: Id;
  profile: AnalysisProfile;
  engineBuild: EngineId['build'];
  nnueNet: string;
  algorithmVersion: number;
  /** The analysis record this was derived from, by its updatedAt. */
  analysisUpdatedAt: IsoDate;
  userColor: Color;
  accuracy?: number;
  /**
   * The user's moves that are not book, in positions neither won nor lost (11.3): so the
   * opening and the endgame do not look good only because of book moves or decided positions.
   */
  phases: Record<GamePhase, MoveTally>;
  /** Only with clock times (11.4.2); null without them. */
  clock: { pressure: MoveTally; calm: MoveTally; spentMs: number; timedMoves: number } | null;
  /** The user's opportunities (11.2), each counted once, at the move where it appeared. */
  opportunities: (Opportunity & { ply: number })[];
  /** Plies where the user's move left a piece hanging (11.4.1). */
  hanging: number[];
  /** The user's inaccuracies and worse that are not book (11.4.3). */
  errors: {
    ply: number;
    positionKey: PositionKey;
    playedUci: Uci;
    classification: 'inaccuracy' | 'mistake' | 'blunder';
  }[];
  /** Opening principles broken (11.4.4); `costly`: the move was an inaccuracy or worse. */
  principles: { ply: number; flag: OpeningPrincipleFlag; costly: boolean }[];
  /** The first ply after which the user stood winning / lost (11.3); null if never. */
  winningPly: number | null;
  losingPly: number | null;
}

/** Cache of position facts by positionKey (6.4). */
export interface PositionFacts {
  positionKey: PositionKey;
  sideToMove: Color;
  threat?: { kind: ThreatKind | 'engine'; uci: Uci; san: San; eval: Eval };
  refutationLine: Uci[];
  materialSwing: number;
  tags: TacticalTheme[];
  phase: GamePhase;
}

// ---------- local to one device (not synced) ----------

export interface AnalysisJob {
  id: Id;
  gameId: Id;
  profile: AnalysisProfile;
  status: 'queued' | 'running' | 'paused' | 'done' | 'failed';
  priority: number; // a game the user opens jumps to the top
  /** 'second-pass-only': positions that became critical after an algorithm version change (8.6). */
  kind: 'full' | 'second-pass-only';
  queuedAt: IsoDate;
  startedAt?: IsoDate;
  finishedAt?: IsoDate;
  attempts: number;
  lastError?: string;
}

export interface ImportFilters {
  dateFrom?: IsoDate;
  dateTo?: IsoDate;
  speeds: Speed[];
  skipVariants: boolean;
  importFilteredWithoutStats: boolean;
}

export type ImportOutcome = 'imported' | 'duplicate' | 'error' | 'skipped';

export interface ImportBatch {
  id: Id;
  fileName?: string;
  startedAt: IsoDate;
  finishedAt?: IsoDate;
  filters: ImportFilters;
  counts: { imported: number; duplicates: number; errors: number; skipped: number };
  items: { index: number; outcome: ImportOutcome; reason?: string; gameId?: Id }[];
}

// ---------- training ----------

export type ReviewResult = 'correct' | 'hint' | 'wrong' | 'skipped';

/** ts-fsrs card fields (A4.3, ADR-0015). */
export interface SrsState {
  due: IsoDate;
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  state: 'new' | 'learning' | 'review' | 'relearning';
  lastReview?: IsoDate;
  /** ts-fsrs fields kept so the next step is computed right (A4.3). */
  scheduledDays?: number;
  learningSteps?: number;
}

export interface TrainingItem extends SyncMeta {
  id: Id;
  sourceType: 'game-mistake' | 'repertoire' | 'puzzle' | 'endgame';
  sourceGameId?: Id;
  sourcePly?: number;
  fen: string;
  positionKey: PositionKey;
  /** The move that was played. Shown on the board (lesson 4); unique together with positionKey. */
  playedUci?: Uci;
  solutionUci: Uci[];
  acceptableUci: Uci[]; // other moves that keep the evaluation
  tags: TacticalTheme[];
  difficulty?: number;
  srs: SrsState;
  history: { at: IsoDate; result: ReviewResult; hintsUsed: number }[];
}

/** An open practice session ("continue · exercise N", lesson 24). Local to the device. */
export interface TrainingSession {
  id: Id;
  kind: 'daily' | 'practice-theme';
  itemIds: Id[];
  currentIndex: number;
  results: Record<Id, ReviewResult>;
  startedAt: IsoDate;
  finishedAt?: IsoDate;
}

// ---------- openings (part B) ----------

export interface OpeningNode {
  positionKey: PositionKey;
  move: San;
  explanationHe: string[];
  source: string;
  license: string;
  reviewed: boolean;
  reviewedAt?: IsoDate;
}

export interface Opening {
  id: Id;
  nameHe: string;
  nameEn: string;
  eco: string[];
  rootMoves: San[];
  family: string;
  side: Color;
  contentVersion: number;
  nodes: OpeningNode[];
}

export interface Repertoire extends SyncMeta {
  id: Id;
  color: Color;
  name: string;
  nodes: { positionKey: PositionKey; chosenUci: Uci; notes?: string }[];
}

export interface RepertoireProgress {
  ownerId: Id | null;
  repertoireId: Id;
  positionKey: PositionKey;
  srs: SrsState;
  lastPracticedAt?: IsoDate;
  results: ReviewResult[];
}

// ---------- explanations (A8) ----------

export type ExplanationField =
  'played' | 'best' | 'threat' | 'why-bad' | 'idea' | 'principle' | 'question';

export interface ExplanationCache {
  /** hash of positionKey, playedUci, engine build, profile, promptVersion, model and level */
  key: string;
  createdAt: IsoDate;
  output: { sentences: { field: ExplanationField; text: string }[] };
}

// ---------- device-to-device file until sync (lesson 20) ----------

/**
 * Export/import file for moving the library and analyses between devices before A7.
 * Merge rule: by id (Game and GameAnalysis ids are the same on every device);
 * the record with the later updatedAt wins.
 */
export interface ExportBundle {
  format: 'chess-coach-export';
  formatVersion: 1;
  exportedAt: IsoDate;
  schemaVersion: number;
  games: Game[];
  analyses: GameAnalysis[];
  moveTrees: MoveTree[];
  trainingItems: TrainingItem[];
  profile?: UserProfile;
}
