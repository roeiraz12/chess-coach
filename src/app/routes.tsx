import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './AppShell';
import { MorePage } from '../pages/MorePage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { AboutPage } from '../pages/about/AboutPage';
import { TransferPage } from '../pages/transfer/TransferPage';
import { LibraryPage } from '../pages/library/LibraryPage';
import { ImportPage } from '../pages/import/ImportPage';
import { ImportWizard } from '../pages/import/ImportWizard';
import { AnalysisPage } from '../pages/AnalysisPage';
import { HomePage } from '../pages/home/HomePage';
import { ProfilePage } from '../pages/profile/ProfilePage';
import { ProfileDetails } from '../pages/profile/ProfileDetails';

// Lab pages load the board and engine code, so they are split out of the main bundle.
const LabIndex = lazy(() => import('../lab/LabIndex'));
const EngineBench = lazy(() => import('../lab/engine/EngineBench'));
const BoardRtlLab = lazy(() => import('../lab/board/BoardRtlLab'));
const BotMatchLab = lazy(() => import('../lab/bots/BotMatchLab'));
// The game screen loads the board (chessground): split out too.
const GamePage = lazy(() =>
  import('../pages/game/GamePage').then((m) => ({ default: m.GamePage })),
);

// The daily review uses the board too.
const TrainPage = lazy(() =>
  import('../pages/train/TrainPage').then((m) => ({ default: m.TrainPage })),
);

// Playing the bot uses the board and the engine.
const PlayPage = lazy(() =>
  import('../pages/play/PlayPage').then((m) => ({ default: m.PlayPage })),
);

const lazyPage = (node: ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="train" element={lazyPage(<TrainPage />)} />
        <Route path="train/practice" element={lazyPage(<TrainPage practice />)} />
        <Route path="play" element={lazyPage(<PlayPage />)} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="import" element={<ImportPage />} />
        <Route path="import/many" element={<ImportWizard />} />
        <Route path="game/:id" element={lazyPage(<GamePage />)} />
        <Route path="analysis" element={<AnalysisPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="profile/details" element={<ProfileDetails />} />
        <Route path="more" element={<MorePage />} />
        <Route path="more/settings" element={<SettingsPage />} />
        <Route path="more/about" element={<AboutPage />} />
        <Route path="more/transfer" element={<TransferPage />} />
        <Route path="lab" element={lazyPage(<LabIndex />)} />
        <Route path="lab/engine" element={lazyPage(<EngineBench />)} />
        {/* Same page, served with COOP/COEP headers so multi-thread builds can run (_headers). */}
        <Route path="lab/mt/engine" element={lazyPage(<EngineBench />)} />
        <Route path="lab/board" element={lazyPage(<BoardRtlLab />)} />
        <Route path="lab/bots" element={lazyPage(<BotMatchLab />)} />
        {/* An address the app does not have (an old link): home. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
