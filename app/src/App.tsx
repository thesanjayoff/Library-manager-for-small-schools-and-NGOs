import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { useDb } from './context/DbContext';
import { useAuth } from './context/AuthContext';
import { useScheduler } from './hooks/useScheduler';
import { Layout } from './components/Layout';
import { SetupWizardPage } from './pages/SetupWizardPage';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';

// Route-level code splitting: a low-end phone only downloads the page it's
// actually opening (plus the always-needed shell above), not the whole app —
// matters most for exceljs (import/export) and the barcode/transliteration
// tooling, which are otherwise the biggest chunks in the bundle.
const CataloguePage = lazy(() => import('./pages/CataloguePage').then((m) => ({ default: m.CataloguePage })));
const BookFormPage = lazy(() => import('./pages/BookFormPage').then((m) => ({ default: m.BookFormPage })));
const BookDetailPage = lazy(() => import('./pages/BookDetailPage').then((m) => ({ default: m.BookDetailPage })));
const MembersPage = lazy(() => import('./pages/MembersPage').then((m) => ({ default: m.MembersPage })));
const MemberFormPage = lazy(() => import('./pages/MemberFormPage').then((m) => ({ default: m.MemberFormPage })));
const LendingPage = lazy(() => import('./pages/LendingPage').then((m) => ({ default: m.LendingPage })));
const RemindersPage = lazy(() => import('./pages/RemindersPage').then((m) => ({ default: m.RemindersPage })));
const StocktakePage = lazy(() => import('./pages/StocktakePage').then((m) => ({ default: m.StocktakePage })));
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const ImportExportPage = lazy(() => import('./pages/ImportExportPage').then((m) => ({ default: m.ImportExportPage })));
const LabelsPage = lazy(() => import('./pages/LabelsPage').then((m) => ({ default: m.LabelsPage })));
const OpacPage = lazy(() => import('./pages/OpacPage').then((m) => ({ default: m.OpacPage })));
const KioskPage = lazy(() => import('./pages/KioskPage').then((m) => ({ default: m.KioskPage })));
const BackupPage = lazy(() => import('./pages/BackupPage').then((m) => ({ default: m.BackupPage })));
const TrashPage = lazy(() => import('./pages/TrashPage').then((m) => ({ default: m.TrashPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const HelpPage = lazy(() => import('./pages/HelpPage').then((m) => ({ default: m.HelpPage })));

function PageFallback() {
  return <p style={{ padding: 24 }}>…</p>;
}

export default function App() {
  const db = useDb();
  const { currentStaff } = useAuth();
  const setupCompleted = useLiveQuery(() => db.settings.get('app_settings').then((r) => !!(r?.value as { setupCompletedAt?: number })?.setupCompletedAt), [db]);

  useScheduler(!!setupCompleted && !!currentStaff);

  if (setupCompleted === undefined) return null;

  return (
    <Suspense fallback={<PageFallback />}>
      <Routes>
        <Route path="/kiosk" element={<KioskPage />} />
        <Route path="/opac" element={<OpacPage />} />
        {!setupCompleted ? (
          <Route path="*" element={<SetupWizardPage />} />
        ) : !currentStaff ? (
          <Route path="*" element={<LoginPage />} />
        ) : (
          <Route element={<Layout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/catalogue" element={<CataloguePage />} />
            <Route path="/catalogue/new" element={<BookFormPage />} />
            <Route path="/catalogue/:id" element={<BookDetailPage />} />
            <Route path="/catalogue/:id/edit" element={<BookFormPage />} />
            <Route path="/members" element={<MembersPage />} />
            <Route path="/members/new" element={<MemberFormPage />} />
            <Route path="/members/:id/edit" element={<MemberFormPage />} />
            <Route path="/lending" element={<LendingPage />} />
            <Route path="/reminders" element={<RemindersPage />} />
            <Route path="/stocktake" element={<StocktakePage />} />
            <Route path="/reports" element={<ReportsPage />} />
            <Route path="/import-export" element={<ImportExportPage />} />
            <Route path="/labels" element={<LabelsPage />} />
            <Route path="/backup" element={<BackupPage />} />
            <Route path="/trash" element={<TrashPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        )}
      </Routes>
    </Suspense>
  );
}
