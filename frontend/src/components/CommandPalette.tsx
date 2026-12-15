import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { api } from '../lib/api';
import type { Project, Strategy } from '../lib/types';
import { cn, timeAgo } from '../lib/utils';
import { useStudio, type WorkbenchTab } from '../store/studio';

/* Ctrl+K / Cmd+K: jump anywhere, open files, switch strategy, rebuild. */

interface Command { id: string; group: string; label: string; hint?: string; keys?: string; run: () => void }

function score(q: string, text: string): number {
  if (!q) return 1;
  const t = text.toLowerCase();
  if (t.includes(q)) return 100 - t.indexOf(q);
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length ? 10 : 0;
}

export default function CommandPalette() {
  const open = useStudio((s) => s.paletteOpen);
  const setOpen = useStudio((s) => s.setPalette);
  const files = useStudio((s) => s.files);
  const running = useStudio((s) => s.running);
  const projectId = useStudio((s) => s.projectId);
  const strategy = useStudio((s) => s.strategy);
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [projects, setProjects] = useState<Project[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!useStudio.getState().paletteOpen);
      } else if (e.key === 'Escape' && useStudio.getState().paletteOpen) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setOpen]);

  useEffect(() => {
    if (!open) return;
    setQ('');
    setSel(0);
    api.projects().then((p) => setProjects(p.slice(0, 8))).catch(() => setProjects([]));
    window.setTimeout(() => input.current?.focus(), 30);
  }, [open]);

  const commands = useMemo<Command[]>(() => {
    const st = useStudio.getState;
    const go = (to: string) => () => navigate(to);
    const tab = (t: WorkbenchTab) => () => { navigate('/'); st().setWbTab(t); };
    const out: Command[] = [
      { id: 'nav-studio', group: 'Navigate', label: 'Studio', keys: '01', run: go('/') },
      { id: 'nav-models', group: 'Navigate', label: 'Model Arena', keys: '02', run: go('/models') },
      { id: 'nav-projects', group: 'Navigate', label: 'Projects', keys: '03', run: go('/projects') },
      { id: 'nav-metrics', group: 'Navigate', label: 'Telemetry', keys: '04', run: go('/metrics') },
      { id: 'nav-settings', group: 'Navigate', label: 'Settings / API keys', keys: '05', run: go('/settings') },
      { id: 'new', group: 'Project', label: 'New project', run: () => { if (running) return toast.error('A run is in progress'); st().newProject(); navigate('/'); } },
    ];
    if (projectId && !running) {
      out.push({ id: 'rebuild', group: 'Project', label: 'Rebuild and repair', hint: 'run the build again and fix anything that fails', run: () => { navigate('/'); st().run('Rebuild the project and fix any build or runtime errors. Keep the features and design as they are.'); } });
      out.push({ id: 'refresh', group: 'Project', label: 'Reload preview', run: () => { st().refreshPreview(); tab('preview')(); } });
    }
    if (running) out.push({ id: 'cancel', group: 'Project', label: 'Stop the current run', run: () => st().cancel() });
    ([['live', 'Live code + preview'], ['preview', 'Preview in device'], ['code', 'Source editor'], ['structure', '3D structure'], ['build', 'Build log'], ['plan', 'Architect plan']] as const)
      .forEach(([id, label]) => out.push({ id: `tab-${id}`, group: 'View', label, run: tab(id) }));
    (['balanced', 'quality', 'speed', 'free'] as Strategy[]).forEach((s) =>
      out.push({ id: `strat-${s}`, group: 'Model strategy', label: `Strategy: ${s}`, hint: s === strategy ? 'current' : undefined, run: () => { st().setStrategy(s); toast.success(`Strategy set to ${s}`); } }));
    Object.keys(files).sort().forEach((f) =>
      out.push({ id: `file-${f}`, group: 'Files', label: f, run: () => { st().setActiveFile(f); tab('code')(); } }));
    projects.forEach((p) =>
      out.push({ id: `proj-${p.id}`, group: 'Recent projects', label: p.title ?? p.name, hint: `${p.build_ok ? 'pass' : p.build_ok === false ? 'fail' : '--'} / ${timeAgo(p.updated_at)}`,
        run: () => { navigate('/'); st().openProject(p.id).catch((e: Error) => toast.error(e.message)); } }));
    return out;
  }, [navigate, files, projects, projectId, running, strategy]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return commands.map((c) => ({ c, s: score(needle, `${c.group} ${c.label}`) })).filter((x) => x.s > 0)
      .sort((a, b) => (needle ? b.s - a.s : 0)).map((x) => x.c).slice(0, 60);
  }, [commands, q]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => { list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const exec = (c: Command | undefined) => { if (!c) return; setOpen(false); c.run(); };

  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[60] flex items-start justify-center bg-void/70 pt-[12vh] backdrop-blur-sm"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={() => setOpen(false)} style={{ perspective: 1200 }}>
          <motion.div onMouseDown={(e) => e.stopPropagation()}
            initial={{ opacity: 0, rotateX: 28, y: -30, scale: 0.94 }} animate={{ opacity: 1, rotateX: 0, y: 0, scale: 1 }} exit={{ opacity: 0, rotateX: -16, y: -16, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }} style={{ transformOrigin: 'top center' }}
            className="panel ticks ticks-heat w-[min(640px,92vw)] overflow-hidden shadow-[0_40px_120px_-20px_rgba(255,91,20,0.25),0_0_0_1px_#2c323a]">
            <div className="flex items-center gap-3 border-b border-steel-700 px-4">
              <span className="readout text-[12px] text-heat">&gt;</span>
              <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a command, file or project"
                onKeyDown={(e) => {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setSel((i) => Math.min(shown.length - 1, i + 1)); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((i) => Math.max(0, i - 1)); }
                  else if (e.key === 'Enter') { e.preventDefault(); exec(shown[sel]); }
                }}
                className="h-12 flex-1 bg-transparent font-mono text-[13px] text-steel-100 outline-none placeholder:text-steel-500" />
              <kbd className="border border-steel-700 px-1.5 py-0.5 font-mono text-[10.5px] text-steel-500">ESC</kbd>
            </div>
            <div ref={list} className="max-h-[52vh] overflow-y-auto py-1">
              {shown.length === 0 && <div className="px-4 py-6 font-mono text-[12px] text-steel-500">No match</div>}
              {shown.map((c, i) => (
                <div key={c.id}>
                  {(i === 0 || shown[i - 1].group !== c.group) && <div className="label px-4 pb-1 pt-3 text-[10.5px]">{c.group}</div>}
                  <button data-i={i} onMouseEnter={() => setSel(i)} onClick={() => exec(c)}
                    className={cn('relative flex w-full items-center gap-3 px-4 py-2 text-left font-mono text-[13px] transition-colors',
                      sel === i ? 'bg-steel-800 text-steel-100' : 'text-steel-400')}>
                    {sel === i && <motion.span layoutId="pal-sel" className="absolute inset-y-0 left-0 w-[2px] bg-heat" transition={{ type: 'spring', stiffness: 600, damping: 40 }} />}
                    <span className="min-w-0 flex-1 truncate">{c.label}</span>
                    {c.hint && <span className="shrink-0 text-[11px] text-steel-500">{c.hint}</span>}
                    {c.keys && <span className="readout shrink-0 text-[11px] text-steel-500">{c.keys}</span>}
                  </button>
                </div>
              ))}
            </div>
            <div className="flex gap-4 border-t border-steel-700 px-4 py-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-steel-500">
              <span>up/down select</span><span>enter run</span><span className="ml-auto">ctrl+k toggle</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
