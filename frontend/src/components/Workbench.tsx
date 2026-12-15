import { AnimatePresence, motion } from 'motion/react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { previewUrl } from '../lib/api';
import { cn } from '../lib/utils';
import { useStudio } from '../store/studio';
import { errorFiles } from '../lib/telemetry';
import { type WorkbenchTab } from '../store/studio';
import DeviceStage, { DEVICE_LIST, type Device } from './DeviceStage';
import LiveCode from './LiveCode';
import { Dot, Empty, Glyph, Tag } from './ui';

const CodeEditor = lazy(() => import('./CodeEditor'));
const FileTree3D = lazy(() => import('../three/FileTree3D'));

export default function Workbench() {
  const tab = useStudio((s) => s.wbTab);
  const setTab = useStudio((s) => s.setWbTab);
  const streaming = useStudio((s) => !!s.streaming);
  const hasPreview = useStudio((s) => !!s.previewUrl);
  const fileCount = useStudio((s) => Object.keys(s.files).length);
  const builds = useStudio((s) => s.builds);
  const lastBuild = builds[builds.length - 1];

  const tabs: { id: WorkbenchTab; code: string; label: string; meta?: React.ReactNode }[] = [
    { id: 'live', code: 'A', label: 'Live', meta: streaming ? <Dot tone="heat" pulse /> : null },
    { id: 'preview', code: 'B', label: 'Preview', meta: hasPreview ? <Dot tone="ok" /> : null },
    { id: 'code', code: 'C', label: 'Source', meta: fileCount ? <span className="readout text-steel-500">{fileCount}</span> : null },
    { id: 'structure', code: 'D', label: 'Structure' },
    { id: 'build', code: 'E', label: 'Build log', meta: lastBuild ? <Dot tone={lastBuild.ok ? 'ok' : 'fail'} /> : null },
    { id: 'plan', code: 'F', label: 'Plan' },
  ];

  return (
    <div className="panel ticks flex h-full min-h-0 flex-col">
      <div className="flex items-stretch overflow-x-auto border-b border-steel-700">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)}
            className={cn('relative flex items-center gap-2 border-r border-steel-700 px-4 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] transition-colors',
              tab === t.id ? 'bg-steel-850 text-steel-100' : 'text-steel-500 hover:text-steel-200')}>
            {tab === t.id && <motion.span layoutId="wb-tab" className="absolute inset-x-0 top-0 h-[2px] bg-heat" />}
            <span className={tab === t.id ? 'text-heat' : ''}>{t.code}</span>{t.label}{t.meta}
          </button>
        ))}
      </div>
      <div className="relative min-h-0 flex-1">
        <AnimatePresence mode="wait">
          <motion.div key={tab} className="absolute inset-0" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
            {tab === 'live' && <LivePane />}
            {tab === 'preview' && <PreviewPane />}
            {tab === 'structure' && <StructurePane />}
            {tab === 'code' && <CodePane />}
            {tab === 'build' && <BuildPane />}
            {tab === 'plan' && <PlanPane />}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

function LivePane() {
  return (
    <div className="grid h-full grid-cols-1 xl:grid-cols-2">
      <div className="min-h-0 border-steel-700 xl:border-r"><LiveCode /></div>
      <div className="hidden min-h-0 xl:block"><PreviewPane compact /></div>
    </div>
  );
}

function StructurePane() {
  const files = useStudio((s) => s.files);
  const builds = useStudio((s) => s.builds);
  const changed = useStudio((s) => s.changed);
  const active = useStudio((s) => s.activeFile);
  const setActive = useStudio((s) => s.setActiveFile);
  const setTab = useStudio((s) => s.setWbTab);
  const paths = useMemo(() => Object.keys(files), [files]);
  const errors = useMemo(() => errorFiles(builds, files), [builds, files]);
  if (!paths.length) return <Empty code="STRUCT / EMPTY" title="Nothing built yet">The project assembles itself here in 3D as files are written.</Empty>;
  return (
    <div className="relative h-full bg-[radial-gradient(ellipse_at_50%_30%,#111418,#050607_70%)]">
      <Suspense fallback={<div className="label p-4">Loading scene</div>}>
        <FileTree3D files={paths} errors={errors} changed={changed} active={active} onPick={(p) => { setActive(p); setTab('code'); }} />
      </Suspense>
      <div className="pointer-events-none absolute left-3 top-3 space-y-1 font-mono text-[11px] uppercase tracking-[0.16em] text-steel-400">
        <div>files <span className="readout text-steel-100">{paths.length}</span></div>
        <div>changed <span className="readout text-heat">{changed.length}</span></div>
        <div>errors <span className={cn('readout', errors.size ? 'text-fail' : 'text-ok')}>{errors.size}</span></div>
      </div>
      <div className="pointer-events-none absolute bottom-3 right-3 font-mono text-[11px] uppercase tracking-[0.16em] text-steel-500">drag to orbit / click a file to open</div>
    </div>
  );
}

function PreviewPane({ compact = false }: { compact?: boolean }) {
  const url = useStudio((s) => s.previewUrl);
  const nonce = useStudio((s) => s.previewNonce);
  const refresh = useStudio((s) => s.refreshPreview);
  const running = useStudio((s) => s.running);
  const run = useStudio((s) => s.run);
  const [device, setDevice] = useState<Device>(compact ? 'full' : 'laptop');
  const [orbit, setOrbit] = useState(false);
  const [brokenImages, setBrokenImages] = useState<{ src: string; urls: string[] }>({ src: '', urls: [] });
  const [fault, setFault] = useState<{ kind: string; message: string; stack: string; src: string } | null>(null);
  const src = url ? `${previewUrl(url)}?v=${nonce}` : '';

  // The preview frame reports uncaught errors and blank renders (see the backend's preview runtime).
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { source?: string; kind?: string; message?: string; stack?: string } | null;
      if (!d || d.source !== 'deepforge-preview') return;
      if (d.kind === 'ok') return;
      if (d.kind === 'image') {
        setBrokenImages((b) => (b.src === src ? { src, urls: [...b.urls, d.message ?? ''] } : { src, urls: [d.message ?? ''] }));
        return;
      }
      if (d.kind === 'console' && !/error|failed|uncaught/i.test(d.message ?? '')) return;
      setFault((f) => (f && f.src === src && f.kind === 'error' ? f : { kind: d.kind ?? 'error', message: d.message ?? '', stack: d.stack ?? '', src }));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [src]);

  const fixRuntime = () => {
    if (!fault) return;
    run(`The live preview fails at runtime (the build itself passes). Fix the cause so the app renders.\n\n` +
      `${fault.kind === 'blank' ? 'Symptom: the page stays blank, nothing renders into #root.' : `Runtime error: ${fault.message}`}` +
      `${fault.stack ? `\n\nStack:\n${fault.stack.slice(0, 1500)}` : ''}`);
    setFault(null);
  };

  if (!url) {
    return (
      <Empty code={running ? 'PREVIEW / PENDING' : 'PREVIEW / NONE'} title={running ? 'Forging the app' : 'No preview yet'}>
        The live app mounts here once it passes a real TypeScript check and Vite production build.
      </Empty>
    );
  }
  const shown = fault && fault.src === src ? fault : null;
  const images = brokenImages.src === src ? brokenImages.urls : [];
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-steel-700 px-3 py-1.5">
        <div className="flex border border-steel-700">
          {DEVICE_LIST.map((d) => (
            <button key={d.id} onClick={() => setDevice(d.id)}
              className={cn('px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.16em]', device === d.id ? 'bg-steel-700 text-steel-100' : 'text-steel-500 hover:text-steel-200')}>{d.label}</button>
          ))}
        </div>
        {device !== 'full' && (
          <button onClick={() => setOrbit((o) => !o)} title="Slowly orbit the device"
            className={cn('border px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.16em]', orbit ? 'border-heat text-heat' : 'border-steel-700 text-steel-500 hover:text-steel-200')}>Orbit</button>
        )}
        <div className="min-w-0 flex-1 truncate border border-steel-800 bg-steel-950 px-3 py-1 font-mono text-[12px] text-steel-400"><span className="text-ok">200</span> {url}</div>
        <button onClick={refresh} className="p-1.5 text-steel-400 hover:text-heat" title="Reload"><Glyph kind="refresh" /></button>
        <a href={previewUrl(url)} target="_blank" rel="noreferrer" className="p-1.5 text-steel-400 hover:text-heat" title="Open in new tab"><Glyph kind="ext" /></a>
      </div>
      {images.length > 0 && !shown && (
        <div className="flex items-center gap-3 border-b border-warn/30 bg-warn/[0.05] px-3 py-1.5" title={images.join('\n')}>
          <span className="readout shrink-0 text-[11px] uppercase tracking-[0.16em] text-warn">images</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-steel-300">
            {images.length} image{images.length > 1 ? 's' : ''} failed to load and now show a placeholder
          </span>
          <button onClick={() => run(`Some images in the app do not load (dead URLs): ${images.slice(0, 8).join(', ')}. ` +
            'Replace them with https://picsum.photos/seed/<word>/800/600 URLs or inline SVG illustrations.')} disabled={running}
            className="shrink-0 border border-warn/50 px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-warn hover:bg-warn/10 disabled:opacity-60">Replace</button>
        </div>
      )}
      {shown && (
        <div className="flex items-start gap-3 border-b border-fail/40 bg-fail/[0.06] px-3 py-2">
          <span className="readout mt-0.5 shrink-0 text-[11px] uppercase tracking-[0.16em] text-fail">{shown.kind === 'blank' ? 'blank' : 'runtime'}</span>
          <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-steel-200" title={shown.message}>{shown.message}</span>
          <button onClick={fixRuntime} disabled={running}
            className="shrink-0 bg-heat px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.16em] text-black hover:bg-heat-soft disabled:opacity-60">Auto-fix</button>
        </div>
      )}
      <div className={cn('hairline-grid min-h-0 flex-1 bg-steel-950', device === 'full' && 'p-3')}>
        <DeviceStage device={device} orbit={orbit}>
          {/* Sandboxed: generated code cannot reach DeepForge's own origin, storage or cookies. */}
          <iframe key={src} src={src} title="Live preview" className="size-full border-0" sandbox="allow-scripts allow-forms allow-modals allow-popups" />
        </DeviceStage>
      </div>
    </div>
  );
}

interface TreeNode { name: string; path: string; children: TreeNode[]; file: boolean }

function buildTree(paths: string[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', children: [], file: false };
  for (const p of [...paths].sort()) {
    let node = root;
    p.split('/').forEach((part, i, arr) => {
      const isFile = i === arr.length - 1;
      let child = node.children.find((c) => c.name === part && c.file === isFile);
      if (!child) {
        child = { name: part, path: arr.slice(0, i + 1).join('/'), children: [], file: isFile };
        node.children.push(child);
      }
      node = child;
    });
  }
  const sort = (n: TreeNode[]): TreeNode[] =>
    n.sort((a, b) => Number(a.file) - Number(b.file) || a.name.localeCompare(b.name)).map((c) => ({ ...c, children: sort(c.children) }));
  return sort(root.children);
}

function ext(name: string) {
  const e = name.split('.').pop() ?? '';
  return e.length <= 4 ? e : '';
}

function Tree({ nodes, depth = 0 }: { nodes: TreeNode[]; depth?: number }) {
  const active = useStudio((s) => s.activeFile);
  const changed = useStudio((s) => s.changed);
  const setActive = useStudio((s) => s.setActiveFile);
  return (
    <>
      {nodes.map((n) => n.file ? (
        <button key={n.path} onClick={() => setActive(n.path)} style={{ paddingLeft: 12 + depth * 12 }}
          className={cn('flex w-full items-center gap-2 py-1 pr-2 text-left font-mono text-[12.5px] transition-colors',
            active === n.path ? 'bg-steel-800 text-steel-100 shadow-[inset_2px_0_0_var(--color-heat)]' : 'text-steel-400 hover:bg-steel-850 hover:text-steel-200')}>
          <span className="w-7 shrink-0 text-[10.5px] uppercase text-steel-500">{ext(n.name)}</span>
          <span className="truncate">{n.name}</span>
          {changed.includes(n.path) && <span className="ml-auto shrink-0 font-mono text-[10.5px] text-heat" title="changed in last step">M</span>}
        </button>
      ) : (
        <div key={n.path}>
          <div style={{ paddingLeft: 12 + depth * 12 }} className="py-1 font-mono text-[12px] text-steel-500">{n.name}/</div>
          <Tree nodes={n.children} depth={depth + 1} />
        </div>
      ))}
    </>
  );
}

function CodePane() {
  const files = useStudio((s) => s.files);
  const active = useStudio((s) => s.activeFile);
  const tree = useMemo(() => buildTree(Object.keys(files)), [files]);
  if (!Object.keys(files).length) return <Empty code="SRC / EMPTY" title="No files yet">Source files appear here as the coder agent writes them.</Empty>;
  const content = active ? files[active] ?? '' : '';
  const lines = content ? content.split('\n').length : 0;
  return (
    <div className="flex h-full">
      <div className="w-56 shrink-0 overflow-y-auto border-r border-steel-700 bg-steel-950 py-2">
        <div className="label px-3 pb-2">Tree / {Object.keys(files).length}</div>
        <Tree nodes={tree} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-steel-700 px-3 py-1.5">
          <span className="truncate font-mono text-[12px] text-steel-300">{active}</span>
          <div className="flex items-center gap-3">
            <span className="readout text-[11px] text-steel-500">{lines} ln</span>
            <button onClick={() => { void navigator.clipboard.writeText(content); toast.success('Copied'); }} className="p-1 text-steel-400 hover:text-heat" title="Copy"><Glyph kind="copy" /></button>
          </div>
        </div>
        <div className="min-h-0 flex-1">
          <Suspense fallback={<div className="label p-4">Loading editor</div>}>
            <CodeEditor path={active} value={content} />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

function BuildPane() {
  const logs = useStudio((s) => s.logs);
  const builds = useStudio((s) => s.builds);
  return (
    <div className="flex h-full flex-col">
      {builds.length > 0 && (
        <div className="flex flex-wrap gap-2 border-b border-steel-700 p-3">
          {builds.map((b, i) => (
            <div key={i} className={cn('border px-3 py-2', b.ok ? 'border-ok/30' : 'border-fail/40')}>
              <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.14em]">
                <span className={b.ok ? 'text-ok' : 'text-fail'}>{b.ok ? 'pass' : 'fail'}</span>
                <span className="text-steel-300">{b.attempt === 0 ? 'initial build' : `after fix ${b.attempt}`}</span>
                <span className="readout text-steel-500">{b.duration}s</span>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {b.checks.map((c) => <Tag key={c.stage} tone={c.skipped ? 'steel' : c.ok ? 'ok' : 'fail'}>{c.stage}</Tag>)}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="scanlines min-h-0 flex-1 overflow-y-auto bg-steel-950 p-4 font-mono text-[12.5px] leading-relaxed">
        {logs.length === 0 ? <span className="text-steel-500">$ awaiting first run<span className="ml-1 inline-block h-3 w-1.5 animate-blink bg-heat align-middle" /></span> : logs.map((l, i) => (
          <div key={i} className={cn('whitespace-pre-wrap',
            l.kind === 'error' && 'text-fail', l.kind === 'ok' && 'text-ok', l.kind === 'llm' && 'text-heat-soft', l.kind === 'warn' && 'text-warn', l.kind === 'info' && 'text-steel-300')}>
            <span className="text-steel-500">{new Date(l.at).toLocaleTimeString([], { hour12: false })}  </span>{l.text}
          </div>
        ))}
      </div>
    </div>
  );
}

function PlanPane() {
  const plan = useStudio((s) => s.plan);
  if (!plan) return <Empty code="PLAN / NONE" title="No plan yet">The architect agent's design (files, features, API) shows up here.</Empty>;
  return (
    <div className="h-full space-y-6 overflow-y-auto p-6">
      <div>
        <div className="label mb-2">Architecture</div>
        <h2 className="text-2xl font-medium tracking-tight text-steel-100">{plan.title}</h2>
        <p className="mt-1 max-w-2xl text-sm text-steel-400">{plan.description}</p>
        {plan.style && <p className="mt-2 font-mono text-[12px] text-heat-soft">style: {plan.style}</p>}
      </div>
      {!!plan.features?.length && (
        <div>
          <div className="label mb-2">Features / {plan.features.length}</div>
          <div className="grid gap-px border border-steel-800 bg-steel-800 sm:grid-cols-2">
            {plan.features.map((f, i) => (
              <div key={f} className="flex gap-3 bg-steel-900 px-3 py-2 text-xs text-steel-300"><span className="readout text-steel-500">{String(i + 1).padStart(2, '0')}</span>{f}</div>
            ))}
          </div>
        </div>
      )}
      {!!plan.files?.length && (
        <div>
          <div className="label mb-2">Files / {plan.files.length}</div>
          {plan.files.map((f, i) => (
            <motion.div key={f.path} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}
              className="flex gap-4 border-b border-steel-800 py-2 text-xs">
              <span className="w-56 shrink-0 truncate font-mono text-steel-100">{f.path}</span><span className="text-steel-400">{f.purpose}</span>
            </motion.div>
          ))}
        </div>
      )}
      {!!plan.api?.length && (
        <div>
          <div className="label mb-2">API</div>
          {plan.api.map((a) => (
            <div key={a.method + a.path} className="flex gap-3 border-b border-steel-800 py-2 font-mono text-xs"><Tag tone="heat">{a.method}</Tag><span className="text-steel-100">{a.path}</span><span className="text-steel-500">{a.purpose}</span></div>
          ))}
        </div>
      )}
    </div>
  );
}
