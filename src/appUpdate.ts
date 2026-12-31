/**
 * When a new version of the app takes over (the service worker, vite.config.ts).
 *
 * A new version is downloaded and waits; the page keeps running the old one, whole. It takes
 * over, and the page reloads, only while the app is in the background and no page with unsaved
 * work is open. Otherwise it waits for the next time that is so, or for the next start, when the
 * browser activates it by itself.
 *
 * A reload stops the analysis queue. It loses the position it was working on, at most: every
 * position is saved, and a job left "running" runs again (services/analysis/queue.ts).
 */

/**
 * Leaving the app is part of the work on these pages (copying a PGN, choosing a file, checking a
 * name on Chess.com, the share sheet), or an exercise or a game is being played there.
 */
const BUSY_PAGES = /^\/(import|transfer|settings|train|play)(\/|$)/;

export function updateInBackground(
  registration: ServiceWorkerRegistration,
  reload: () => void = () => location.reload(),
): void {
  const { serviceWorker } = navigator;
  // On the very first visit the worker takes the page as well: that is not a new version.
  let controlled = serviceWorker.controller !== null;
  let outdated = false; // a new version took over, and this page still runs the old one

  const tryUpdate = () => {
    if (document.visibilityState !== 'hidden' || BUSY_PAGES.test(location.pathname)) return;
    if (outdated) reload();
    else registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
  };

  serviceWorker.addEventListener('controllerchange', () => {
    // Usually after our own message, and in the background. It may also come from another window.
    if (controlled) outdated = true;
    controlled = true;
    tryUpdate();
  });
  document.addEventListener('visibilitychange', tryUpdate);
  registration.addEventListener('updatefound', () => {
    // Ready only now, while the app is already in the background.
    registration.installing?.addEventListener('statechange', tryUpdate);
  });
  // The old version's files are gone, and the user opened a page that was not loaded yet.
  window.addEventListener('vite:preloadError', () => {
    if (outdated) reload();
  });
}
