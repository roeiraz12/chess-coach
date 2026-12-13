import { lazy, Suspense, type ReactNode } from 'react';
import { Route, Routes } from 'react-router';
import { AppShell } from './AppShell';
import { StagePage } from '../pages/StagePage';
import { MorePage } from '../pages/MorePage';
import { SettingsPage } from '../pages/settings/SettingsPage';
import { LibraryPage } from '../pages/library/LibraryPage';
import { ImportPage } from '../pages/import/ImportPage';
import { ImportWizard } from '../pages/import/ImportWizard';

// Lab pages load the board and engine code, so they are split out of the main bundle.
const LabIndex = lazy(() => import('../lab/LabIndex'));
const EngineBench = lazy(() => import('../lab/engine/EngineBench'));
const BoardRtlLab = lazy(() => import('../lab/board/BoardRtlLab'));

const lazyPage = (node: ReactNode) => <Suspense fallback={null}>{node}</Suspense>;

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<StagePage title="nav.home" stage="A6" />} />
        <Route path="library" element={<LibraryPage />} />
        <Route path="import" element={<ImportPage />} />
        <Route path="import/many" element={<ImportWizard />} />
        {/* The game screen is A1 task 8. */}
        <Route path="game/:id" element={<StagePage title="game.title" stage="A1" />} />
        <Route path="analysis" element={<StagePage title="nav.analysis" stage="A2" />} />
        <Route path="profile" element={<StagePage title="nav.profile" stage="A6" />} />
        <Route path="more" element={<MorePage />} />
        <Route path="more/settings" element={<SettingsPage />} />
        <Route path="lab" element={lazyPage(<LabIndex />)} />
        <Route path="lab/engine" element={lazyPage(<EngineBench />)} />
        {/* Same page, served with COOP/COEP headers so multi-thread builds can run (_headers). */}
        <Route path="lab/mt/engine" element={lazyPage(<EngineBench />)} />
        <Route path="lab/board" element={lazyPage(<BoardRtlLab />)} />
        <Route path="*" element={<StagePage title="nav.home" stage="A6" />} />
      </Route>
    </Routes>
  );
}
