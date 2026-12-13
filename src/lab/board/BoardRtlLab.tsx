import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { Key } from '@lichess-org/chessground/types';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.brown.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import { Chess } from 'chessops/chess';
import { chessgroundDests } from 'chessops/compat';
import { makeFen } from 'chessops/fen';
import { parseUci } from 'chessops/util';
import { t } from '../../i18n/t';
import page from '../../pages/Page.module.css';
import styles from './BoardRtlLab.module.css';

const LRI = '⁦';
const PDI = '⁩';

/**
 * Measures where each character of a token is drawn. True when the drawn order (left to right)
 * equals the written order, i.e. the token was not scrambled by the bidi algorithm.
 */
function drawnInOrder(el: HTMLElement): boolean {
  const node = el.firstChild;
  if (!node || node.nodeType !== Node.TEXT_NODE) return false;
  const text = node.textContent ?? '';
  const chars: { ch: string; x: number }[] = [];
  for (let i = 0; i < text.length; i++) {
    if (/[⁦⁩\s]/.test(text[i]!)) continue;
    const range = document.createRange();
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    chars.push({ ch: text[i]!, x: range.getBoundingClientRect().x });
  }
  const written = chars.map((c) => c.ch).join('');
  const drawn = [...chars]
    .sort((a, b) => a.x - b.x)
    .map((c) => c.ch)
    .join('');
  return written === drawn;
}

/** Chess token for Hebrew text: isolated LTR element + LRI…PDI characters (lesson 3). */
function Tok({ children, withMarks }: { children: string; withMarks: boolean }) {
  return <bdi dir="ltr">{withMarks ? LRI + children + PDI : children}</bdi>;
}

const CHECKS = [
  'a משמאל ו-h מימין (מצד הלבן)',
  'אחרי סיבוב: h משמאל ו-a מימין',
  'גרירת כלי עובדת במגע',
  'נגיעה בכלי ואז במשבצת עובדת',
  'נקודות על יעדים חוקיים',
  'החצים במקום הנכון (e2→e4 אפור, g1→f3 כחול)',
  'משבצת המלך באדום כשיש שח',
  'השמות מעל ומתחת מתחלפים בסיבוב',
  'החלקה אופקית מחוץ לגרירה נספרת, וגרירת כלי לא נספרת כהחלקה',
  'בתיבה A: מסעים והערכות (כמו 10. ♕h4 או +1.4) נקראים בסדר הנכון ולא מבולגנים',
  'בתיבה B: אותו דבר',
];

/** Lab page: chessground inside the RTL shell. Not a product screen. */
export default function BoardRtlLab() {
  const boardRef = useRef<HTMLDivElement>(null);
  const groundRef = useRef<Api | null>(null);
  const posRef = useRef(Chess.default());
  const [orientation, setOrientation] = useState<'white' | 'black'>('white');
  const [moves, setMoves] = useState<string[]>([]);
  const [swipes, setSwipes] = useState({ next: 0, prev: 0 });
  const [checked, setChecked] = useState<boolean[]>(() => CHECKS.map(() => false));
  const bidiRef = useRef<HTMLDivElement>(null);
  const [bidiResult, setBidiResult] = useState<{ A: string; B: string } | null>(null);

  useEffect(() => {
    // Wait one frame so layout is final, then measure every token in groups A and B.
    const id = requestAnimationFrame(() => {
      const score = (group: string) => {
        const tokens = [
          ...(bidiRef.current?.querySelectorAll<HTMLElement>(`[data-group="${group}"] bdi`) ?? []),
        ];
        const ok = tokens.filter(drawnInOrder).length;
        return `${ok}/${tokens.length}`;
      };
      setBidiResult({ A: score('A'), B: score('B') });
    });
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    if (!boardRef.current) return;
    const pos = posRef.current;
    const ground = Chessground(boardRef.current, {
      fen: makeFen(pos.toSetup()),
      orientation: 'white',
      coordinates: true,
      turnColor: 'white',
      movable: {
        free: false,
        color: 'both',
        dests: chessgroundDests(pos),
        showDests: true,
        events: {
          after: (orig: Key, dest: Key) => {
            const p = posRef.current;
            // Promotion is always to a queen in the lab (the real UI will ask).
            const promotes = dest[1] === '8' || dest[1] === '1';
            const plain = parseUci(orig + dest);
            const move =
              promotes && plain && !p.isLegal(plain) ? parseUci(orig + dest + 'q') : plain;
            if (!move || !p.isLegal(move)) return;
            p.play(move);
            setMoves((m) => [...m, orig + dest]);
            ground.set({
              fen: makeFen(p.toSetup()),
              turnColor: p.turn,
              check: p.isCheck() ? p.turn : false,
              movable: { dests: chessgroundDests(p) },
            });
          },
        },
      },
      drawable: {
        autoShapes: [
          { orig: 'e2', dest: 'e4', brush: 'paleGrey' },
          { orig: 'g1', dest: 'f3', brush: 'blue' },
        ],
      },
    });
    groundRef.current = ground;
    return () => ground.destroy();
  }, []);

  useEffect(() => {
    groundRef.current?.set({ orientation });
  }, [orientation]);

  // Swipe rule from lesson 14: on the board, more than 40px and 1.5× more horizontal than vertical.
  // A gesture that starts on a piece is a drag, not a swipe.
  const start = useRef<{ x: number; y: number; onPiece: boolean } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    const onPiece = (e.target as Element).closest('piece') !== null;
    start.current = { x: e.clientX, y: e.clientY, onPiece };
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s || s.onPiece) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      // Current direction on the board (lesson 30): swipe left = next move.
      setSwipes((sw) => (dx < 0 ? { ...sw, next: sw.next + 1 } : { ...sw, prev: sw.prev + 1 }));
    }
  };

  const top = orientation === 'white' ? 'שחור (למעלה)' : 'לבן (למעלה)';
  const bottom = orientation === 'white' ? 'לבן (למטה)' : 'שחור (למטה)';

  const results = [
    ...CHECKS.map((c, i) => `${checked[i] ? '✓' : '✗'} ${c}`),
    `bidi measured: A ${bidiResult?.A ?? '?'}, B ${bidiResult?.B ?? '?'}`,
  ].join('\n');

  return (
    <section className={styles.lab}>
      <h1 className={page.title}>{t('lab.board')}</h1>

      <div className={styles.player}>{top}</div>
      <div className={styles.boardWrap} onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
        <div ref={boardRef} className={styles.board} />
      </div>
      <div className={styles.player}>{bottom}</div>

      <div className={styles.buttons}>
        <button
          type="button"
          onClick={() => setOrientation((o) => (o === 'white' ? 'black' : 'white'))}
        >
          סיבוב
        </button>
      </div>

      <p className={styles.muted}>
        מסעים: <bdi dir="ltr">{moves.join(' ') || '—'}</bdi> · החלקות: הבא {swipes.next}, הקודם{' '}
        {swipes.prev}
      </p>

      <h2 className={styles.h2}>כיווניות בטקסט</h2>
      <div ref={bidiRef} className={styles.lab}>
        {[false, true].map((marks) => (
          <div key={String(marks)} className={styles.bidi} data-group={marks ? 'B' : 'A'}>
            <b>
              {marks ? 'B' : 'A'}
              {bidiResult && ` · מדידה: ${bidiResult[marks ? 'B' : 'A']} תקינים`}
            </b>
            <p>
              שיחקת <Tok withMarks={marks}>10... ?</Tok> והשארת את הפרש בלי הגנה.
            </p>
            <p>
              עדיף היה <Tok withMarks={marks}>10. ♕h4</Tok> ואחריו{' '}
              <Tok withMarks={marks}>11. ♘xf6+</Tok>.
            </p>
            <p>
              ההערכה ירדה מ-<Tok withMarks={marks}>+1.4</Tok> ל-<Tok withMarks={marks}>M3</Tok>{' '}
              נגדך.
            </p>
          </div>
        ))}
      </div>

      <h2 className={styles.h2}>בדיקה</h2>
      <ul className={styles.checks}>
        {CHECKS.map((c, i) => (
          <li key={c}>
            <label>
              <input
                type="checkbox"
                checked={checked[i]}
                onChange={(e) =>
                  setChecked((prev) => prev.map((v, j) => (j === i ? e.target.checked : v)))
                }
              />
              {c}
            </label>
          </li>
        ))}
      </ul>
      <div className={styles.buttons}>
        <button
          type="button"
          onClick={() => navigator.clipboard?.writeText(`${navigator.userAgent}\n${results}`)}
        >
          העתק תוצאות
        </button>
      </div>

      <p>
        <Link to="/lab">{t('lab.back')}</Link>
      </p>
    </section>
  );
}
