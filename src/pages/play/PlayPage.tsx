import { useEffect, useState } from 'react';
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
import { botMove } from '../../services/bot/bot';
import {
  CLOCK_MINUTES,
  clockLeft,
  endOf,
  loadBotGame,
  loadSetup,
  newGame,
  nodesOf,
  resume,
  saveBotGame,
  saveSetup,
  takeback,
  timeEnd,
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
 * (lesson 32): back, safety, settings; under it, a new game across the width (owner's ask).
 * No hint against the bot (owner's decision).
 */
export function PlayPage() {
  const [game, setGame] = useState<BotGame | null>(() => loadBotGame());
  const [setup, setSetup] = useState<BotSetup>(() => loadSetup());

  useEffect(() => saveBotGame(game), [game]);

  function start(s: BotSetup) {
    saveSetup(s);
    setSetup(s);
    setGame(newGame(s));
  }

  if (!game) return <SetupScreen setup={setup} onStart={start} />;
  return (
    <GameScreen
      key={game.id}
      game={game}
      onChange={setGame}
      onNew={() =>
        start({
          ...setup,
          level: game.level,
          safety: game.safety,
          evalBar: game.evalBar ?? false,
          minutes: game.clock ? game.clock.initialMs / 60_000 : null,
        })
      }
      onSetup={() => setGame(null)}
    />
  );
}

function SetupScreen({ setup, onStart }: { setup: BotSetup; onStart: (s: BotSetup) => void }) {
  const [s, set] = useState(setup);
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
      <button
        type="button"
        className={`${controls.primary} ${styles.start}`}
        onClick={() => onStart(s)}
      >
        {t('play.start')}
      </button>
    </section>
  );
}

function GameScreen({
  game,
  onChange,
  onNew,
  onSetup,
}: {
  game: BotGame;
  onChange: (g: BotGame) => void;
  onNew: () => void;
  onSetup: () => void;
}) {
  const profile = useProfile();
  const nodes = nodesOf(game);
  const node = nodes[nodes.length - 1]!;
  const { fen } = node;
  const turn = turnOf(fen);
  const end = endOf(nodes) ?? timeEnd(game);
  const botTurn = !end && turn !== game.userColor;
  // After "back", the bot waits on its turn until the user lets it play.
  const botWaits = botTurn && game.paused === true;
  const [engineError, setEngineError] = useState(false);
  useMoveSound(node, profile?.settings.sounds ?? true);

  // The clocks tick while the game is on; the side whose time runs out loses.
  const [now, setNow] = useState(() => Date.now());
  const ticking = game.clock !== undefined && !end;
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [ticking]);
  useEffect(() => {
    const flagged = ticking ? withFlag(game, now) : undefined;
    if (flagged) onChange(flagged);
  });
  const botColor = game.userColor === 'white' ? 'black' : 'white';
  const botClock = clockLeft(game, botColor, now, !!end);
  const myClock = clockLeft(game, game.userColor, now, !!end);

  // The engine's eval bar (owner's ask), after the bot's own move in the engine's queue.
  const evalAt = useLiveEval(
    game.evalBar ? fen : undefined,
    EVAL_BAR_NODES,
    undefined,
    'background',
  );

  // A finished game goes to the library once, unless turned off in the settings (A5).
  const saveOn = profile ? (profile.settings.saveBotGames ?? true) : undefined;
  useEffect(() => {
    if (!end || game.savedGameId || !saveOn) return;
    const userName = profile?.chessUsername?.trim() || t('play.me');
    void saveToLibrary(game, nodes, end, userName).then(
      (id) => id && onChange({ ...game, savedGameId: id }),
    );
    // Once per finished game.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [end?.result, saveOn]);

  // The bot's move: after a short pause, from the engine; a takeback or a new game cancels it.
  const movesKey = game.moves.join(' ');
  useEffect(() => {
    if (!botTurn || botWaits) return;
    const service = typeof Worker === 'undefined' ? undefined : engineService();
    if (!service) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      botMove(fen, game.level, service, Math.random, ctrl.signal).then(
        (uci) => {
          if (ctrl.signal.aborted || !uci) return;
          const next = withMove(game, uci);
          if (next) onChange(next);
        },
        (e: unknown) => {
          if (!isAbort(e)) setEngineError(true);
        },
      );
    }, BOT_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    // The position decides; `game` and `onChange` are fresh on every move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botTurn, botWaits, movesKey]);

  // Piece safety on the user's turn only: the habit is to check before your own move.
  const position = game.safety && !end && !botTurn ? positionOf(fen) : null;
  const arrows = position ? safetyArrows(position, game.userColor) : undefined;

  return (
    <section className={styles.page}>
      <div className={styles.header}>
        <span className={styles.bot}>
          🤖 {t('play.bot', { level: levelName(game.level) })}{' '}
          <ChessToken>{`(${eloOf(game.level)})`}</ChessToken>
        </span>
        <Captured fen={fen} color={botColor} />
        {botClock !== undefined && <Clock ms={botClock} running={botTurn && !botWaits} />}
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
          dests={botTurn || end ? new Map() : destsOf(fen, false)}
          lastMove={node.uci || undefined}
          arrows={arrows}
          kings={end ? kingMarksOf(fen, end.result) : undefined}
          onMove={(from, to) => {
            const next = withMove(game, from + to);
            if (next) onChange(next);
          }}
        />
      </div>
      <div className={styles.statusRow}>
        <span className={styles.mine}>
          <Captured fen={fen} color={game.userColor} />
        </span>
        <p className={styles.status} role="status" data-end={end ? endKind(end, game) : undefined}>
          {end
            ? endText(end, game)
            : engineError
              ? t('play.engineError')
              : botWaits
                ? null
                : botTurn
                  ? t('play.thinking')
                  : null}
          {botWaits && (
            <button type="button" className={styles.toGame} onClick={() => onChange(resume(game))}>
              {t('play.resume')}
            </button>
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
        {myClock !== undefined && <Clock ms={myClock} running={!end && !botTurn} />}
      </div>
      <div className={controls.row}>
        <button
          type="button"
          className={controls.secondary}
          disabled={game.moves.length === 0}
          onClick={() => onChange(takeback(game))}
        >
          {t('play.back')}
        </button>
        <button
          type="button"
          className={`${controls.secondary} ${styles.toggle}`}
          aria-pressed={game.safety}
          onClick={() => onChange({ ...game, safety: !game.safety })}
        >
          {t('play.safetyButton')}
        </button>
        <button type="button" className={controls.secondary} onClick={onSetup}>
          {t('play.setup')}
        </button>
      </div>
      <button
        type="button"
        className={`${end ? controls.primary : controls.secondary} ${styles.newGame}`}
        onClick={onNew}
      >
        {t('play.new')}
      </button>
    </section>
  );
}

/** A clock, bold while it runs. */
function Clock({ ms, running }: { ms: number; running: boolean }) {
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
