import { AnimatePresence, motion } from 'motion/react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { api, type Health } from '../lib/api';
import { cn } from '../lib/utils';
import { useStudio } from '../store/studio';
import logo from '../logo.svg';
import CommandPalette from './CommandPalette';
import ErrorBoundary from './ErrorBoundary';
import { Dot } from './ui';

const Backdrop = lazy(() => import('../three/Backdrop'));

const NAV = [
  { to: '/', code: '01', label: 'Studio' },
  { to: '/models', code: '02', label: 'Model Arena' },
  { to: '/projects', code: '03', label: 'Projects' },
  { to: '/metrics', code: '04', label: 'Telemetry' },
  { to: '/settings', code: '05', label: 'Settings' },
];

function useHealth() {
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = () => api.health().then((h) => alive && setHealth(h)).catch(() => alive && setHealth(null));
    tick();
    const id = window.setInterval(tick, 8000);
    return () => { alive = false; window.clearInterval(id); };
  }, []);
  return health;
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return <span className="readout">{now.toLocaleTimeString([], { hour12: false })}</span>;
}

export default function Layout() {
  const location = useLocation();
  const conn = useStudio((s) => s.conn);
  const running = useStudio((s) => s.running);
  const connect = useStudio((s) => s.connect);
  const setPalette = useStudio((s) => s.setPalette);
  const health = useHealth();
  const toolReady = health?.toolchain.status === 'ready';

  useEffect(() => connect(), [connect]);

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-void">
      <div className="noise pointer-events-none fixed inset-0 z-50" />
      <CommandPalette />

      {/* System bar */}
      <div className="relative z-30 flex h-9 shrink-0 items-center gap-5 border-b border-steel-700 bg-steel-950 px-4 font-mono text-[11px] uppercase tracking-[0.18em] text-steel-400">
        <div className="flex items-center gap-2.5 text-steel-100">
          <img src={logo} alt="" className="size-4" />
          <span className="tracking-[0.28em]">DeepForge</span>
          <span className="text-steel-500">/ {health?.version ?? '2.0.0'}</span>
        </div>
        <span className="hidden h-3 w-px bg-steel-700 md:block" />
        <div className="hidden items-center gap-2 md:flex">
          <Dot tone={conn === 'open' ? 'ok' : conn === 'connecting' ? 'warn' : 'fail'} pulse={conn !== 'open'} />
          Link {conn === 'open' ? 'up' : conn === 'connecting' ? 'sync' : 'down'}
        </div>
        <div className="hidden items-center gap-2 md:flex" title={health?.toolchain.message}>
          <Dot tone={toolReady ? 'ok' : 'warn'} />
          Toolchain {health ? (toolReady ? 'ready' : health.toolchain.status) : '--'}
        </div>
        <div className="flex items-center gap-2">
          <Dot tone={running ? 'heat' : 'steel'} pulse={running} />
          {running ? <span className="text-heat">Forge active</span> : 'Forge idle'}
        </div>
        <div className="ml-auto flex items-center gap-4">
          <button onClick={() => setPalette(true)} className="hidden items-center gap-2 border border-steel-700 px-2 py-0.5 text-steel-400 transition-colors hover:border-heat hover:text-heat sm:flex">
            Command <kbd className="text-steel-500">Ctrl K</kbd>
          </button>
          <span className="hidden lg:inline">Node {health?.node ? 'ok' : '--'}</span>
          <Clock />
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1">
        {/* Rail */}
        <aside className="relative z-20 flex w-14 shrink-0 flex-col border-r border-steel-700 bg-steel-950 lg:w-52">
          <nav className="flex flex-col py-3">
            {NAV.map(({ to, code, label }) => (
              <NavLink key={to} to={to} end={to === '/'}>
                {({ isActive }) => (
                  <div className={cn('group relative flex items-center gap-3 px-4 py-3 font-mono text-[12px] uppercase tracking-[0.18em] transition-colors',
                    isActive ? 'text-steel-100' : 'text-steel-500 hover:text-steel-200')}>
                    {isActive && <motion.span layoutId="rail" className="absolute inset-y-1 left-0 w-[2px] bg-heat" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                    <span className={cn('readout text-[11px]', isActive ? 'text-heat' : 'text-steel-500 group-hover:text-steel-400')}>{code}</span>
                    <span className="hidden lg:inline">{label}</span>
                  </div>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="mt-auto hidden border-t border-steel-700 p-4 lg:block">
            <div className="label mb-2">Pipeline</div>
            <div className="space-y-1 font-mono text-[11px] leading-relaxed text-steel-500">
              <div>scout &gt; classify &gt; plan</div>
              <div>generate &gt; tsc &gt; vite</div>
              <div>fix x3 &gt; preview</div>
            </div>
          </div>
        </aside>

        <main className="relative z-10 min-w-0 flex-1 overflow-hidden" style={{ perspective: 1400 }}>
          {/* One 3D space behind every page; the camera flies between stations on navigation. */}
          <div className="pointer-events-none absolute inset-0 -z-10">
            <Suspense fallback={null}><Backdrop route={location.pathname} /></Suspense>
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(5,6,7,0.3),rgba(5,6,7,0.8)_80%)]" />
          </div>
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, z: -260, rotateY: -14, filter: 'blur(6px)' }}
              animate={{ opacity: 1, z: 0, rotateY: 0, filter: 'blur(0px)' }}
              exit={{ opacity: 0, z: 220, rotateY: 10, filter: 'blur(8px)' }}
              transition={{ duration: 0.55, ease: [0.7, 0, 0.2, 1] }}
              style={{ transformStyle: 'preserve-3d', transformOrigin: '50% 50%' }}
              className="h-full"
            >
              <ErrorBoundary>
                <Outlet />
              </ErrorBoundary>
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
