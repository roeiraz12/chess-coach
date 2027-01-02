import { useState } from 'react';
import { Link } from 'react-router';
import { handOverFile } from '../../services/files/handOver';
import { regradeOld } from '../../services/analysis/regrade';
import { fillStats } from '../../services/profile/stats';
import {
  exportTransfer,
  loadTransfer,
  transferFileName,
  TransferError,
  type LoadResult,
} from '../../services/transfer/transfer';
import { isStorageFull } from '../../services/storage/errors';
import { t } from '../../i18n/t';
import controls from '../../components/controls.module.css';
import pageStyles from '../Page.module.css';
import styles from './TransferPage.module.css';

type State =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'exported'; games: number; analyses: number }
  | { kind: 'loaded'; result: LoadResult }
  | { kind: 'error'; text: string };

/** A full device and a failed read or write are not the file's fault: say which it was. */
const errorText = (e: unknown, action: 'load' | 'export') =>
  t(
    e instanceof TransferError
      ? `transfer.error.${e.kind}`
      : isStorageFull(e)
        ? 'transfer.error.storage-full'
        : `transfer.error.${action}`,
  );

/**
 * More → Move to another device (A2.3, lesson 20): analyse on the computer, then load the
 * file on the phone. Two big buttons; the result in one line.
 */
export function TransferPage() {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const busy = state.kind === 'busy';

  async function onExport() {
    setState({ kind: 'busy' });
    try {
      const file = await exportTransfer();
      const name = transferFileName();
      const json = new File([JSON.stringify(file)], name, { type: 'application/json' });
      const handed = await handOverFile(json);
      setState(
        handed === 'cancelled' // the share sheet was closed: there is no file anywhere
          ? { kind: 'idle' }
          : { kind: 'exported', games: file.games.length, analyses: file.analyses.length },
      );
    } catch (e) {
      setState({ kind: 'error', text: errorText(e, 'export') });
    }
  }

  async function onLoad(chosen: File | undefined) {
    if (!chosen) return;
    setState({ kind: 'busy' });
    try {
      const result = await loadTransfer(await chosen.text());
      // A file from an older app has older grades. The load itself is done: if this fails, it
      // runs again at the next start.
      await regradeOld().catch(() => undefined);
      await fillStats().catch(() => undefined);
      setState({ kind: 'loaded', result });
    } catch (e) {
      setState({ kind: 'error', text: errorText(e, 'load') });
    }
  }

  return (
    <section>
      <Link to="/more" className={controls.back}>
        {t('settings.back')}
      </Link>
      <h1 className={pageStyles.title}>{t('transfer.title')}</h1>
      <p className={styles.note}>{t('transfer.hint')}</p>

      <div className={styles.actions}>
        <button type="button" className={controls.primary} disabled={busy} onClick={onExport}>
          {t('transfer.export')}
        </button>
        <label className={`${controls.secondary} ${busy ? styles.disabled : ''}`}>
          {t('transfer.load')}
          <input
            type="file"
            // No `accept`: some phones grey out .json files.
            className={styles.fileInput}
            disabled={busy}
            onChange={(e) => {
              void onLoad(e.target.files?.[0]);
              e.target.value = ''; // the same file can be chosen again
            }}
          />
        </label>
      </div>

      <p className={styles.result} role="status">
        {state.kind === 'busy' && t('import.working')}
        {state.kind === 'exported' &&
          t('transfer.exported', { games: state.games, analyses: state.analyses })}
        {state.kind === 'loaded' &&
          t('transfer.loaded', {
            added: state.result.gamesAdded,
            known: state.result.gamesKnown,
            analyses: state.result.analysesAdded + state.result.analysesImproved,
          })}
      </p>
      {state.kind === 'error' && (
        <p className={controls.error} role="alert">
          {state.text}
        </p>
      )}
    </section>
  );
}
