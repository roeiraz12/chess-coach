import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { getProfile } from '../../db/db';
import { ChessToken } from '../../components/ChessToken';
import { importGames, NO_FILTERS, type ImportResult } from '../../services/import/importGames';
import { isStorageFull } from '../../services/storage/errors';
import { t, type StringKey } from '../../i18n/t';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import { ImportSummary } from './ImportSummary';
import styles from './Import.module.css';

type Problem = { text: string; move?: string };

/**
 * Import screen (lesson 21): only "one game" here, pasted, with no filters.
 * Many games go through the wizard, so its settings do not crowd this screen.
 */
export function ImportPage() {
  const navigate = useNavigate();
  const [pgn, setPgn] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [many, setMany] = useState<ImportResult | null>(null);

  async function onImport(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      const profile = await getProfile();
      const result = await importGames(pgn, {
        source: 'paste',
        filters: NO_FILTERS,
        username: profile.chessUsername,
      });
      const [item] = result.items;
      if (result.items.length > 1) {
        setMany(result); // several games were pasted: show what happened to each
      } else if (!item) {
        setProblem({ text: t('import.noGame') });
      } else if (item.outcome === 'error') {
        setProblem({ text: t(`import.error.${item.reason}` as StringKey), move: item.move });
      } else if (item.gameId) {
        navigate(`/game/${item.gameId}`); // new or already in the library: open it
      }
    } catch (e) {
      setProblem({
        text: t(isStorageFull(e) ? 'import.error.storage-full' : 'import.error.failed'),
      });
    } finally {
      setBusy(false);
    }
  }

  if (many) {
    return (
      <section>
        <h1 className={pageStyles.title}>{t('import.title')}</h1>
        <ImportSummary
          result={many}
          onMore={() => {
            setMany(null);
            setPgn('');
          }}
        />
      </section>
    );
  }

  return (
    <section>
      <Link to="/library" className={controls.back}>
        {t('settings.back')}
      </Link>
      <h1 className={pageStyles.title}>{t('import.title')}</h1>

      <form className={controls.group} onSubmit={onImport}>
        <label htmlFor="pgn" className={controls.label}>
          {t('import.pasteLabel')}
        </label>
        <textarea
          id="pgn"
          className={controls.textarea}
          value={pgn}
          onChange={(e) => {
            setPgn(e.target.value);
            setProblem(null);
          }}
          dir="ltr"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
        />
        {problem && (
          <p className={controls.error} role="alert">
            {problem.text}
            {problem.move && (
              <>
                {' '}
                <ChessToken>{problem.move}</ChessToken>
              </>
            )}
          </p>
        )}
        <div className={controls.row}>
          <button type="submit" className={controls.primary} disabled={busy || !pgn.trim()}>
            {busy ? t('import.working') : t('import.importOne')}
          </button>
        </div>
      </form>

      <Link to="/import/many" className={`${pageStyles.linkCard} ${styles.manyLink}`}>
        {t('import.many')}
        <small>{t('import.manyHint')}</small>
      </Link>
    </section>
  );
}
