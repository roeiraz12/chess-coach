# מאמן שחמט (Chess Coach)

אפליקציית PWA לניתוח ואימון שחמט אישי: ייבוא משחקים מ-Chess.com, ניתוח עם Stockfish בדפדפן,
הסבר הטעויות, תרגול בחזרה מרווחת, ופרופיל של חוזקות וחולשות. בעברית, מימין לשמאל, קודם כול לטלפון.

**סטטוס:** שלבים A0–A5 בנויים (ייבוא, ניתוח, הסברים, חזרה יומית, משחק מול בוט). ההתקדמות: `IMPLEMENTATION_PLAN.md`.

**האתר:** https://chess-coach-1hy.pages.dev (כל push ל-`main` נפרס אוטומטית).

## התקנה והרצה

דרוש Node 22 ומעלה.

```sh
npm install        # מתקין תלויות ומעתיק את מנוע Stockfish (גרסה קלה) ל-public/engine
npm run dev        # שרת פיתוח: http://localhost:5173
npm test           # בדיקות יחידה
npm run build      # בנייה לפריסה (dist/)
npm run e2e        # בדיקות דפדפן (פעם ראשונה: npx playwright install chromium)
```

ניסויי A0 נמצאים בכתובת `/lab` (מגיעים מ"עוד" ← "ניסויים").

## ארכיטקטורה בקצרה

- React + TypeScript + Vite, ‏PWA עם vite-plugin-pwa.
- לוח: chessground; חוקים, FEN ו-PGN: chessops (של Lichess).
- מנוע: Stockfish 19 ב-WebAssembly (חבילת `stockfish`), ב-Web Worker.
- הנתונים נשמרים במכשיר (IndexedDB). סנכרון אופציונלי בשלב A7.
- החלטות: `docs/adr/`. מודל הנתונים: `src/model/types.ts`. התקדמות: `IMPLEMENTATION_PLAN.md`.

## רישיון

GPL-3.0-or-later (ראו `LICENSE`). הפרויקט משתמש ב-Stockfish, ב-chessground וב-chessops, שכולם תחת GPL-3.0.
הסמלים של הכלים בלוח הניסוי: cburnett (Colin M.L. Burnett, ‏GPLv2+/BSD/CC BY-SA 3.0).
