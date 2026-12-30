import { updateInBackground } from './appUpdate';

/** A pretend service worker: `waiting` answers SKIP_WAITING by taking control of the page. */
function setup(path: string) {
  history.replaceState(null, '', path);
  const container = Object.assign(new EventTarget(), { controller: {} as unknown });
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true });
  const takeOver = () => {
    container.controller = {};
    container.dispatchEvent(new Event('controllerchange'));
  };
  const registration = Object.assign(new EventTarget(), {
    waiting: null as null | { postMessage: (m: { type: string }) => void },
    installing: null as null | EventTarget,
  });
  const reload = vi.fn();
  return {
    container,
    takeOver,
    reload,
    /** A new version finishes installing. */
    install() {
      const worker = Object.assign(new EventTarget(), {
        postMessage: (m: { type: string }) => m.type === 'SKIP_WAITING' && takeOver(),
      });
      registration.installing = worker;
      registration.dispatchEvent(new Event('updatefound'));
      registration.waiting = worker;
      worker.dispatchEvent(new Event('statechange'));
    },
    start: () => updateInBackground(registration as unknown as ServiceWorkerRegistration, reload),
  };
}

function show(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => show('visible'));
afterEach(() => {
  history.replaceState(null, '', '/');
  Reflect.deleteProperty(navigator, 'serviceWorker');
  Reflect.deleteProperty(document, 'visibilityState');
});

describe('a new version of the app', () => {
  it('waits while the app is on the screen, and takes over in the background', () => {
    const app = setup('/library');
    app.start();
    app.install();
    expect(app.reload).not.toHaveBeenCalled();
    show('hidden');
    expect(app.reload).toHaveBeenCalledTimes(1);
  });

  it('takes over at once when it is ready while the app is in the background', () => {
    const app = setup('/');
    app.start();
    show('hidden');
    app.install();
    expect(app.reload).toHaveBeenCalledTimes(1);
  });

  it.each(['/import', '/import/many', '/transfer', '/train', '/play'])(
    'does not reload %s, even in the background (copying a PGN, choosing a file)',
    (path) => {
      const app = setup(path);
      app.start();
      app.install();
      show('hidden');
      expect(app.reload).not.toHaveBeenCalled();
      // The next time the app is left from another page.
      show('visible');
      history.replaceState(null, '', '/library');
      show('hidden');
      expect(app.reload).toHaveBeenCalledTimes(1);
    },
  );

  it('taken over by another window: reloads only when a file of the old version is missing', () => {
    const app = setup('/import');
    app.start();
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(app.reload).not.toHaveBeenCalled(); // no new version: a reload would not help
    app.takeOver();
    expect(app.reload).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(app.reload).toHaveBeenCalledTimes(1);
  });

  it('the first install is not a new version', () => {
    const app = setup('/');
    app.container.controller = null;
    app.start();
    show('hidden');
    app.takeOver();
    expect(app.reload).not.toHaveBeenCalled();
  });
});
