import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { registerSW } from 'virtual:pwa-register';
import { AppRoutes } from './app/routes';
import { updateInBackground } from './appUpdate';
import './styles/global.css';

// The service worker caches the app shell, so the app opens without a network.
// The browser only looks for a new version when the app starts, so also look whenever the app
// comes back to the screen and every hour (owner's feedback: an app left in the background stayed
// on the old version). When the new version takes over: appUpdate.ts.
registerSW({
  immediate: true,
  onNeedReload: () => undefined, // appUpdate.ts reloads, not the plugin
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    updateInBackground(registration);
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
