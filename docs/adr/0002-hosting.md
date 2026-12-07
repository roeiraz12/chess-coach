# ADR-0002: אחסון ופריסה

- **סטטוס:** התקבל ופרוס: https://chess-coach-1hy.pages.dev
- **תאריך:** 2026-12-07
- **שלב:** A0

## הקשר

מפרט 8.2: האחסון חייב לתמוך בכותרות HTTP מותאמות (COOP/COEP), ולכן לא GitHub Pages.

## אפשרויות

1. **Cloudflare Pages** — חינמי, קובץ `_headers`, פריסה מ-GitHub ותצוגה מקדימה לכל PR.
2. Netlify — דומה; מגבלת רוחב פס חודשית קטנה יותר.
3. Firebase Hosting — היה קובע מראש את החלטת הענן של A7.

## החלטה

Cloudflare Pages, פרויקט `chess-coach`, מחובר למאגר `roeiraz12/chess-coach` (ל-GitHub App יש גישה למאגר הזה בלבד). ענף ייצור: `main`. ‏Build: ‏`npm run build`, תיקייה: `dist`, משתנה סביבה `NODE_VERSION=24`.

כתובת: **https://chess-coach-1hy.pages.dev** (הסיומת `-1hy` נקבעה על ידי Cloudflare כי השם `chess-coach` תפוס).

נבדק בפריסה הראשונה (2026-12-07): `/` בלי COOP/COEP; ‏`/lab/mt/engine` ו-`/engine/*` עם COOP/COEP; ה-manifest בעברית עם `dir: rtl`; קובצי המנוע הקלים מוגשים כ-`application/wasm`; המלאים לא קיימים (מוחזר index.html), כמתוכנן.

## נימוק ומגבלות שנמצאו

- **מגבלת 25MB לקובץ:** ה-build המלא של Stockfish (‏`stockfish-19-single.wasm`, ‏94.6MB) לא נכנס. לכן נפרסים רק ה-builds הקלים (~1.7MB). המלא נבדק רק מקומית (`npm run engine:copy-full`).
- **כותרות:** האפליקציה עצמה לא מבודדת (COOP/COEP), כדי שהתחברות Google ב-A7 תישאר פשוטה. רק `/lab/mt/*` (ניסוי ריבוי ליבות) ו-`/engine/*` מקבלים את הכותרות.
- ה-service worker לא מגיש את `/lab/mt/*` מהמטמון (`navigateFallbackDenylist`), כי ל-index.html השמור אין את הכותרות.

## השלכות

- קובצי המנוע נמצאים בנתיב עם גרסה (`/engine/sf-19.0.1/`) ונשמרים במטמון לשנה (`immutable`). החלפת גרסה = נתיב חדש.
