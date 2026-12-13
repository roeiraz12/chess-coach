# Chess Coach — instructions for Claude Code

PWA for chess analysis and training. Hebrew, right-to-left, phone first. A learning project:
the owner is learning frontend by building it.

## Sources of truth

- Spec: `C:\Users\PC\Desktop\פרוייקטים אישיים\שחמט מוקאפ\Chess_Coach_PWA_Spec_for_Claude_Code.md` (v1.2).
- Decisions from the mockup: `C:\Users\PC\Desktop\פרוייקטים אישיים\שחמט מוקאפ\prototype\LESSONS.md`.
  **When a lesson and the spec disagree, the decided lesson wins.**
- The `שחמט מוקאפ` folder is read-only. Never write there. Never copy code from the mockup.
- Progress and open issues: `IMPLEMENTATION_PLAN.md`. Decisions: `docs/adr/`.
- The data model is documented by `src/model/types.ts` itself.

## How we work

- All answers to the user in Hebrew. In plan mode: at least 5 clarifying questions, asked together, before a plan.
- Work only on the first unfinished stage. Before a stage: short plan, files, decisions, acceptance criteria. Wait for approval.
- Small tasks. After each: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, then a git commit.
- **Learning mode:** after each task, explain in simple Hebrew what was built, why, new concepts, and 1–3 files worth reading.
- No placeholder pretending to be a feature. A page not built yet says "ייבנה בשלב X".
- Every new dependency needs a reason: why, its license (GPL-3.0 compatible), its size. Record it in an ADR.
- Never write chess rules or a PGN parser: use chessops.
- No secrets in the repo; use `.env.example`.
- If a requirement is unclear or contradictory: stop and ask.

## UI rules (from the owner)

- Minimum text; everything big and clear; touch targets ≥ 48px.
- Buttons in one row under the board; no long scrolling — pages with swipe instead.
- The board is never flipped by RTL. The user is always at the bottom (lesson 2).
- Chess tokens (moves, squares, evals) inside Hebrew text: `<bdi dir="ltr">` + LRI…PDI (lesson 3).
- All UI strings in `src/i18n/he.json`, read with `t()`.
- CSS Modules + tokens in `src/styles/tokens.css`. Logical properties only (`margin-inline-start`, `inset-inline-end`), never left/right. No purple.

## Commands

|                                                   |                                                                    |
| ------------------------------------------------- | ------------------------------------------------------------------ |
| `npm run dev`                                     | dev server (http://localhost:5173)                                 |
| `npm run build`                                   | typecheck + production build into `dist/`                          |
| `npm run preview`                                 | serve `dist/` (http://localhost:4173)                              |
| `npm run lint` / `npm run typecheck` / `npm test` | quality checks (CI runs all of them)                               |
| `npm run e2e`                                     | Playwright smoke tests against the build                           |
| `npm run engine:copy`                             | copy lite Stockfish builds into `public/engine/` (runs on install) |
| `npm run engine:copy-full`                        | also the ~94MB full builds (local only; never deployed)            |

## Folders

- `src/app/` shell and navigation · `src/pages/` pages · `src/i18n/` strings · `src/styles/` tokens
- `src/model/types.ts` data model · `src/lab/` A0 experiments (`/lab`), kept for A2
- `scripts/` node scripts · `docs/adr/` decisions · `docs/experiments/` measured results
- `fixtures/games/` public test games · `fixtures/private/` the owner's games (gitignored: opponent names)

## Deployment

Cloudflare Pages, connected to GitHub (`roeiraz12/chess-coach`). Push to `main` deploys; each PR gets a preview URL.
Headers in `public/_headers`. Only `/lab/mt/*` and `/engine/*` are cross-origin isolated.

## Git

Branch `main`. Clear commit messages. CI must be green.
