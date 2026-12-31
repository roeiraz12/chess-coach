import { Component, type ReactNode } from 'react';
import { t } from '../../i18n/t';
import controls from '../controls.module.css';
import pageStyles from '../../pages/Page.module.css';

interface Props {
  /** The page's address: moving to another page tries again. */
  path: string;
  children: ReactNode;
}

/**
 * Catches an error while a page is drawn. Without it React removes the whole app and leaves a
 * white screen; with it the bottom navigation stays and the user can go on. React has this only
 * as a class component.
 */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(before: Props) {
    if (this.state.failed && before.path !== this.props.path) this.setState({ failed: false });
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert">
        <h1 className={pageStyles.title}>{t('crash.title')}</h1>
        <p className={pageStyles.muted}>{t('crash.hint')}</p>
        <div className={controls.row}>
          <button type="button" className={controls.primary} onClick={() => location.reload()}>
            {t('crash.reload')}
          </button>
        </div>
      </section>
    );
  }
}
