import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { registerSW } from 'virtual:pwa-register';
import { AppRoutes } from './app/routes';
import './styles/global.css';

// The service worker caches the app shell, so the app opens without a network.
// A new version installs and reloads the page by itself (autoUpdate). The browser only looks
// for one when the app starts, so also look whenever the app comes back to the screen and
// every hour (owner's feedback: an app left in the background stayed on the old version).
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    const check = () => void registration.update().catch(() => undefined);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
    setInterval(check, 60 * 60 * 1000);
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  </StrictMode>,
);
