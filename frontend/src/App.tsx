import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import Layout from './components/Layout';

const Studio = lazy(() => import('./pages/Studio'));
const Models = lazy(() => import('./pages/Models'));
const Projects = lazy(() => import('./pages/Projects'));
const Metrics = lazy(() => import('./pages/Metrics'));
const SettingsPage = lazy(() => import('./pages/Settings'));

function Loading() {
  return (
    <div className="label grid h-full place-items-center">
      <span>Loading<span className="ml-1 inline-block h-2.5 w-1.5 animate-blink bg-heat" /></span>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Studio />} />
            <Route path="models" element={<Models />} />
            <Route path="projects" element={<Projects />} />
            <Route path="metrics" element={<Metrics />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </Suspense>
      <Toaster theme="dark" position="bottom-right" toastOptions={{ className: 'df-toast' }} />
    </BrowserRouter>
  );
}
