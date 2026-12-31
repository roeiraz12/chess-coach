import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { Board } from '../../components/Board/Board';
import { ChessToken } from '../../components/ChessToken';
import { Captured } from '../../components/Captured/Captured';
import { kingMarksOf } from '../../components/Board/kingMarks';
import { EvalBar } from '../../components/EvalBar/EvalBar';
import { useLiveEval } from '../game/useLiveEval';
import { clockText } from '../../services/pgn/notation';
import { useMoveSound } from '../../hooks/useMoveSound';
import { useProfile } from '../../hooks/useProfile';
import { t } from '../../i18n/t';
import type { Color } from '../../model/types';
import { botMove } from '../../services/bot/bot';
import {
  CLOCK_MINUTES,
  clockLeft,
  comeBack,
  gameEnd,
  isOpenGame,
  loadBotGame,
  loadSetup,
  newGame,
  nodesOf,
  resign,
  resume,
  saveBotGame,
  saveSetup,
  takeback,
  withFlag,
  withMove,
  type BotGame,
  type BotSetup,
  type GameEnd,
} from '../../services/bot/game';
import { BOT_LEVELS, BOT_LEVEL_ORDER, STRONG, type BotLevel } from '../../services/bot/levels';
import { engineService, isAbort } from '../../services/engine/engineService';
import { destsOf, isCheck, positionOf, turnOf } from '../../services/game/position';
import { safetyArrows } from '../../services/facts/safety';
import { saveToLibrary } from '../../services/bot/save';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './PlayPage.module.css';

/** The bot answers after a short pause, so the user sees what it played (A5). */
const BOT_DELAY_MS = 500;
/** The eval bar's engine work per position: quick, so the bot's move never waits long. */
const EVAL_BAR_NODES = 50_000;

const levelName = (level: BotLevel) =>
  level === STRONG ? t('play.strong') : t('play.levelN', { n: level });
const eloOf = (level: BotLevel) => t('play.elo', { elo: BOT_LEVELS[level].elo });

/**
 * Playing the bot (spec 10, A5): a setup screen (level, color, piece safety), then the game.
 * The game is kept on the device, so a reload continues it. One row of buttons under the board
 * (lesson 32): back, safety, resign, settings; under it, a new game across the width (owner's
 * ask). No hint against the bot (owner's decision).
 */
export function PlayPage() {
  const [game, setGame] = useState<BotGame | null>(() => {
    const saved = loadBotGame();
    return saved && comeBack(saved);
  });
  const [setup, setSetup] = useState<BotSetup>(() => loadSetup());
  // The setup over a game: the game stays until "start" replaces it (owner's decision).
  const [setupOpen, setSetupOpen] = useState(false);

  useEffect(() => saveBotGame(game), [game]);

  // Always from the game as it is now: the bot's move and the save come late, and must not
  // bring back an old copy of the game.
  const update = useCallback(
    (change: (g: BotGame) => BotGame) => setGame((g) => g && change(g)),
    [],
  );

  function start(s: BotSetup) {
    saveSetup(s);
    setSetup(s);
    setGame(newGame(s));
    showSetup(false);
  }

  function backToGame() {
    const now = Date.now();
    update((g) => comeBack(g, now));
    showSetup(false);
  }

  /** Each screen opens at its top, not where the other one was scrolled to. */
  function showSetup(open: boolean) {
    setSetupOpen(open);
    window.scrollTo(0, 0);
  }

  if (!game || setupOpen)
    return <SetupScreen setup={setup} onStart={start} game={game} onBack={backToGame} />;
  return (
    <GameScreen
      key={game.id}
      game={game}
      update={update}
      onNew={() =>
        start({
          ...setup,
          level: game.level,
          safety: game.safety,
          evalBar: game.evalBar ?? false,
          minutes: game.clock ? game.clock.initialMs / 60_000 : null,
        })
      }
      onSetup={() => showSetup(true)}
    />
  );
}

function SetupScreen({
  setup,
  onStart,
  game,
  onBack,
}: {
  setup: BotSetup;
  onStart: (s: BotSetup) => void;
  /** The game that is still there: "back to the game", and "start" asks before replacing it. */
  game: BotGame | null;
  onBack: () => void;
}) {
  const [s, set] = useState(setup);
  const [asking, setAsking] = useState(false);
  return (
    <section className={styles.page}>
      <h1 className={pageStyles.title}>{t('play.title')}</h1>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{t('play.level')}</legend>
        <div className={styles.levels}>
          {BOT_LEVEL_ORDER.map((level) => (
            <button
              key={level}
              type="button"
              className={styles.choice}
              aria-pressed={s.level === level}
              onClick={() => set({ ...s, level })}
            >
              <span>{levelName(level)}</span>
              <small dir="ltr">{eloOf(level)}</small>
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{t('play.color')}</legend>
        <div className={controls.row}>
          {(['white', 'black', 'random'] as const).map((color) => (
            <button
              key={color}
              type="button"
              className={styles.choice}
              aria-pressed={s.color === color}
              onClick={() => set({ ...s, color })}
            >
              {t(`play.${color}`)}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{t('play.safety')}</legend>
        <div className={controls.row}>
          {([true, false] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              className={styles.choice}
              aria-pressed={s.safety === on}
              onClick={() => set({ ...s, safety: on })}
            >
              {t(on ? 'play.on' : 'play.off')}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{t('play.clock')}</legend>
        <div className={controls.row}>
          {CLOCK_MINUTES.map((minutes) => (
            <button
              key={String(minutes)}
              type="button"
              className={styles.choice}
              aria-pressed={(s.minutes ?? null) === minutes}
              onClick={() => set({ ...s, minutes })}
            >
              {minutes ? t('play.minutes', { n: minutes }) : t('play.noClock')}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className={styles.group}>
        <legend className={styles.legend}>{t('play.evalBar')}</legend>
        <div className={controls.row}>
          {([true, false] as const).map((on) => (
            <button
              key={String(on)}
              type="button"
              className={styles.choice}
              aria-pressed={(s.evalBar ?? false) === on}
              onClick={() => set({ ...s, evalBar: on })}
            >
              {t(on ? 'play.shown' : 'play.hidden')}
            </button>
          ))}
        </div>
      </fieldset>
      {asking ? (
        <Confirm
          question={t('play.newConfirm')}
          yes={t('play.newYes')}
          onYes={() => onStart(s)}
          onCancel={() => setAsking(false)}
        />
      ) : (
        <>
          <button
            type="button"
            className={`${controls.primary} ${styles.start}`}
            onClick={() =>
              game && game.moves.length > 0 && isOpenGame(game) ? setAsking(true) : onStart(s)
            }
          >
            {t('play.start')}
          </button>
          {game && (
            <button
              type="button"
              className={`${controls.secondary} ${styles.newGame}`}
              onClick={onBack}
            >
              {t('play.toGame')}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** A yes / cancel question in the place of the buttons that led to it. */
function Confirm({
  question,
  yes,
  onYes,
  onCancel,
}: {
  question: string;
  yes: string;
  onYes: () => void;
  onCancel: () => void;
}) {
  return (
    <div className={styles.confirm} role="alertdialog" aria-labelledby="play-ask">
      <p id="play-ask" className={styles.question}>
        {question}
      </p>
      <div className={controls.row}>
        <button type="button" className={controls.primary} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className={controls.secondary} onClick={onCancel}>
          {t('play.cancel')}
        </button>
      </div>
    </div>
  );
}

function GameScreen({
  game,
  update,
  onNew,
  onSetup,
}: {
  game: BotGame;
  update: (change: (g: BotGame) => BotGame) => void;
  onNew: () => void;
  onSetup: () => void;
}) {
  const profile = useProfile();
  const { startFen, moves } = game;
  const nodes = useMemo(() => nodesOf({ startFen, moves }), [startFen, moves]);
  const node = nodes[nodes.length - 1]!;
  const { fen } = node;
  const turn = turnOf(fen);
  const end = gameEnd(game, nodes);
  const over = end !== undefined;
  const botTurn = !over && turn !== game.userColor;
  // After "back", or when the engine failed, the bot waits until the user lets it play.
  const botWaits = botTurn && game.paused === true;
  const [engineError, setEngineError] = useState(false);
  // What the user is asked to confirm, in place of the buttons.
  const [asking, setAsking] = useState<'new' | 'resign' | null>(null);
  useMoveSound(node, profile?.settings.sounds ?? true);

  // While the page is hidden the bot does not think, and its clock stands (owner's decision).
  const [shown, setShown] = useState(() => !document.hidden);
  useEffect(() => {
    const onChange = () => {
      const now = Date.now();
      if (!document.hidden) update((g) => comeBack(g, now));
      setShown(!document.hidden);
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, [update]);
  const botThinks = botTurn && !botWaits && shown;

  // The side whose time runs out loses. One timer until then; the ticking is in Clock.
  const clockRuns = game.clock !== undefined && !over && (!botTurn || botThinks);
  useEffect(() => {
    if (!clockRuns) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => {
      const now = Date.now();
      const left = clockLeft(game, turn, now) ?? 0;
      if (left > 0) timer = setTimeout(check, left);
      else update((g) => withFlag(g, now) ?? g);
    };
    check();
    return () => clearTimeout(timer);
  }, [clockRuns, game, turn, update]);
  const botColor = game.userColor === 'white' ? 'black' : 'white';

  // The engine's eval bar (owner's ask), after the bot's own move in the engine's queue.
  const evalAt = useLiveEval(
    game.evalBar ? fen : undefined,
    EVAL_BAR_NODES,
    undefined,
    'background',
  );

  // A finished game goes to the library once, unless turned off in the settings (A5).
  const saveOn = profile ? (profile.settings.saveBotGames ?? true) : undefined;
  const movesKey = moves.join(' ');
  useEffect(() => {
    if (!end || game.savedGameId || !saveOn) return;
    const userName = profile?.chessUsername?.trim() || t('play.me');
    void saveToLibrary(game, nodes, end, userName).then((id) => {
      if (!id) return;
      // Only on the ending that was saved: the user may have gone back or started a new game.
      update((g) =>
        g.id === game.id && g.moves.join(' ') === movesKey && gameEnd(g)?.reason === end.reason
          ? { ...g, savedGameId: id }
          : g,
      );
    });
    // Once per ending.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end?.reason, movesKey, saveOn]);

  // The bot's move: after a short pause, from the engine; a takeback or a new game cancels it.
  const { id, level } = game;
  useEffect(() => {
    if (!botThinks) return;
    const service = typeof Worker === 'undefined' ? undefined : engineService();
    if (!service) return;
    const ctrl = new AbortController();
    const here = (g: BotGame) => g.id === id && g.moves.join(' ') === movesKey;
    const timer = setTimeout(() => {
      botMove(fen, level, service, Math.random, ctrl.signal).then(
        (uci) => {
          if (ctrl.signal.aborted || !uci) return;
          const now = Date.now();
          update((g) => (here(g) ? (withMove(g, uci, now) ?? g) : g));
        },
        (e: unknown) => {
          if (ctrl.signal.aborted || isAbort(e)) return;
          // The bot waits, so its clock stands, until the user asks it to try again.
          setEngineError(true);
          update((g) => (here(g) ? { ...g, paused: true } : g));
        },
      );
    }, BOT_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [botThinks, id, level, movesKey, fen, update]);

  // New objects only when the position changes, so the board is not worked out again for nothing.
  const dests = useMemo(
    () => (botTurn || over ? new Map<string, string[]>() : destsOf(fen, false)),
    [fen, botTurn, over],
  );
  // Piece safety on the user's turn only: the habit is to check before your own move.
  const { safety, userColor } = game;
  const arrows = useMemo(() => {
    const position = safety && !over && !botTurn ? positionOf(fen) : null;
    return position ? safetyArrows(position, userColor) : undefined;
  }, [fen, safety, userColor, over, botTurn]);

  function back() {
    const now = Date.now();
    setAsking(null);
    setEngineError(false);
    update((g) => takeback(g, now));
  }

  function letBotPlay() {
    const now = Date.now();
    setEngineError(false);
    update((g) => resume(g, now));
  }

  function confirmed() {
    setAsking(null);
    if (asking === 'new') onNew();
    else update(resign);
  }

  return (
    <section className={styles.page}>
      <div className={styles.header}>
        <span className={styles.bot}>
          🤖 {t('play.bot', { level: levelName(game.level) })}{' '}
          <ChessToken>{`(${eloOf(game.level)})`}</ChessToken>
        </span>
        <Captured fen={fen} color={botColor} />
        {game.clock && <Clock game={game} color={botColor} running={botThinks} over={over} />}
      </div>
      <div className={styles.boardBox} dir="ltr">
        {game.evalBar && (
          <EvalBar
            winPct={evalAt(fen)?.winPct}
            ev={evalAt(fen)?.eval}
            orientation={game.userColor}
          />
        )}
        <Board
          fen={fen}
          orientation={game.userColor}
          turnColor={turn}
          check={isCheck(fen)}
          dests={dests}
          lastMove={node.uci || undefined}
          arrows={arrows}
          kings={end ? kingMarksOf(fen, end.result) : undefined}
          onMove={(from, to) => {
            const now = Date.now();
            update((g) => withMove(g, from + to, now) ?? g);
          }}
        />
      </div>
      <div className={styles.statusRow}>
        <span className={styles.mine}>
          <Captured fen={fen} color={game.userColor} />
        </span>
        <p className={styles.status} role="status" data-end={end ? endKind(end, game) : undefined}>
          {end && endText(end, game)}
          {botWaits && (
            <>
              {engineError && <>{t('play.engineError')} </>}
              <button type="button" className={styles.toGame} onClick={letBotPlay}>
                {t(engineError ? 'play.retry' : 'play.resume')}
              </button>
            </>
          )}
          {end && game.savedGameId && (
            <>
              {' · '}
              <Link to={`/game/${game.savedGameId}`} className={styles.toGame}>
                {t('play.toAnalysis')}
              </Link>
            </>
          )}
        </p>
        {game.clock && (
          <Clock game={game} color={game.userColor} running={!over && !botTurn} over={over} />
        )}
      </div>
      {asking && !over ? (
        <Confirm
          question={t(asking === 'new' ? 'play.newConfirm' : 'play.resignConfirm')}
          yes={t(asking === 'new' ? 'play.newYes' : 'play.resignYes')}
          onYes={confirmed}
          onCancel={() => setAsking(null)}
        />
      ) : (
        <>
          <div className={styles.buttons}>
            {/* With no moves there is still something to take back: time that ran out. */}
            <RowButton
              icon="↶"
              label={t('play.back')}
              disabled={moves.length === 0 && !over}
              onClick={back}
            />
            <RowButton
              icon="🛡"
              label={t('play.safetyButton')}
              pressed={safety}
              onClick={() => update((g) => ({ ...g, safety: !g.safety }))}
            />
            <RowButton
              icon="⚑"
              label={t('play.resign')}
              disabled={moves.length === 0 || over}
              onClick={() => setAsking('resign')}
            />
            <RowButton icon="⚙" label={t('play.setup')} onClick={onSetup} />
          </div>
          <button
            type="button"
            className={`${over ? controls.primary : controls.secondary} ${styles.newGame}`}
            onClick={() => (over || moves.length === 0 ? onNew() : setAsking('new'))}
          >
            {t('play.new')}
          </button>
        </>
      )}
    </section>
  );
}

/** A button of the row under the board: the icon over the word, so four fit a narrow phone. */
function RowButton({
  icon,
  label,
  pressed,
  disabled,
  onClick,
}: {
  icon: string;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`${controls.secondary} ${styles.rowButton}`}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </button>
  );
}

/** One side's clock, bold while it runs. It ticks by itself, so the page does not. */
function Clock({
  game,
  color,
  running,
  over,
}: {
  game: BotGame;
  color: Color;
  running: boolean;
  over: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [running]);
  const ms = clockLeft(game, color, now, over) ?? 0;
  return (
    <span
      className={styles.clock}
      data-running={running || undefined}
      data-low={ms < 30_000 || undefined}
    >
      <ChessToken>{clockText(ms)}</ChessToken>
    </span>
  );
}

function endKind(end: GameEnd, game: BotGame) {
  if (!end.winner) return 'draw';
  return end.winner === game.userColor ? 'won' : 'lost';
}

function endText(end: GameEnd, game: BotGame) {
  return `${t(`play.${endKind(end, game)}`)} · ${t(`play.reason.${end.reason}`)}`;
}
