# ADR-0001: הסטאק

- **סטטוס:** התקבל (אושר בתוכנית A0)
- **תאריך:** 2026-12-07
- **שלב:** A0

## הקשר

מפרט 14.1 מציע סטאק לאישור ב-A0. הפרויקט לימודי (פרונטאנד), טלפון קודם, ‏local-first, ‏GPL-3.0.

## החלטה

| שכבה        | בחירה                                        | גרסה       | רישיון           | נימוק                                             |
| ----------- | -------------------------------------------- | ---------- | ---------------- | ------------------------------------------------- |
| UI          | React + TypeScript (strict)                  | 19.3 / 6.0 | MIT / Apache-2.0 | הנפוץ ביותר ללמידה; טיפוסים תופסים טעויות         |
| Build       | Vite                                         | 8.4        | MIT              | מהיר, פשוט                                        |
| PWA         | vite-plugin-pwa (Workbox, generateSW)        | 2.0        | MIT              | precache למעטפת; המנוע במטמון runtime             |
| ניתוב       | react-router (declarative, BrowserRouter)    | 8.5        | MIT              | מוכר; Cloudflare Pages עושה SPA fallback          |
| עיצוב       | CSS Modules + משתני CSS                      | —          | —                | בלי תלות; תכונות לוגיות פותרות RTL                |
| מחרוזות     | `he.json` + `t()` משלנו                      | —          | —                | שפה אחת לא מצדיקה ספרייה                          |
| לוח         | @lichess-org/chessground                     | 10.5       | GPL-3.0+         | החבילה `chessground` הישנה סומנה deprecated ב-npm |
| חוקים / PGN | chessops                                     | 0.15       | GPL-3.0+         | המפרט אוסר לכתוב חוקים בעצמנו                     |
| מנוע        | stockfish (nmrugg) — מוצמד                   | 19.0.1     | GPL-3.0          | ראו ADR-0003                                      |
| אחסון       | Dexie (A1), ts-fsrs (A4)                     | —          | Apache-2.0 / MIT | לא מותקנים ב-A0                                   |
| בדיקות      | Vitest + Testing Library, ‏Playwright        | 5.1 / 1.65 | MIT / Apache-2.0 |                                                   |
| איכות       | ESLint (flat) + typescript-eslint + Prettier | 10 / 8 / 3 | MIT              |                                                   |
| מנהל חבילות | npm                                          | 11         |                  | כבר מותקן; פחות כלים חדשים                        |
| CI          | GitHub Actions                               |            |                  | lint → typecheck → vitest → build → Playwright    |
| פריסה       | Cloudflare Pages                             |            |                  | ראו ADR-0002                                      |

## השלכות

- `npm audit`: 0 פגיעויות בתלויות הייצור; 4 בינוניות בתלויות פיתוח בלבד (נבדק 2026-12-07).
- גדלים: ה-bundle הראשי כ-84KB gzip; דפי הניסוי נטענים בנפרד (lazy).
- להחליף את Router או להוסיף ספריית i18n — רק עם ADR חדש.
