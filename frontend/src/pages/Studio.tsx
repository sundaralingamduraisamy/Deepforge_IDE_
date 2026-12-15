import { AnimatePresence, motion } from 'motion/react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import ChatThread from '../components/ChatThread';
import PipelineTrack from '../components/PipelineTrack';
import PromptComposer from '../components/PromptComposer';
import ScoutPanel from '../components/ScoutPanel';
import TelemetryHud from '../components/TelemetryHud';
import Workbench from '../components/Workbench';
import { Button, Cursor, Decode, Dot, Glyph, Tag } from '../components/ui';
import { api, downloadProject } from '../lib/api';
import type { CatalogModel, ProviderInfo } from '../lib/types';
import { cn, PROVIDER_COLORS, shortModel } from '../lib/utils';
import { PIPELINE, useStudio } from '../store/studio';
import type { BuildState } from '../three/ForgeScene';

const ForgeScene = lazy(() => import('../three/ForgeScene'));
const AgentGraph = lazy(() => import('../three/AgentGraph'));

const EXAMPLES = [
  'Crypto portfolio tracker with allocation chart and price alerts',
  'Kanban board with drag and drop, tags and local storage',
  'Fitness log with weekly goals, streaks and progress rings',
  'Recipe finder with filters, favourites and a FastAPI backend',
];

const PROCESS = [
  ['Scout', 'Lists every model your keys unlock, scores it per agent role and live-pings the best.'],
  ['Forge', 'Architect plans the files, coder writes React 19 + TypeScript + Tailwind 4.'],
  ['Verify', 'Real tsc and Vite build. Errors go to a fixer agent until the build is clean.'],
] as const;

function useFleet() {
  const [fleet, setFleet] = useState<{ providers: ProviderInfo[]; models: CatalogModel[] } | null>(null);
  useEffect(() => {
    api.models().then(setFleet).catch(() => setFleet({ providers: [], models: [] }));
  }, []);
  return fleet;
}

function HeroHud() {
  const fleet = useFleet();
  const online = fleet?.providers.filter((p) => p.reachable) ?? [];
  const top = fleet?.models.length ? [...fleet.models].sort((a, b) => b.scores.coder - a.scores.coder).slice(0, 4) : [];
  return (
    <motion.div initial={{ opacity: 0, x: 30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.6, duration: 0.8, ease: [0.7, 0, 0.2, 1] }}
      className="panel ticks hidden w-[300px] bg-steel-950/85 backdrop-blur-sm xl:block">
      <div className="flex items-center justify-between border-b border-steel-700 px-4 py-2">
        <span className="label text-steel-200">Fleet status</span>
        <span className="readout text-[11px] text-heat">LIVE</span>
      </div>
      <div className="grid grid-cols-2 border-b border-steel-700">
        <div className="border-r border-steel-700 p-4">
          <div className="label">Providers</div>
          <div className="readout mt-2 text-3xl text-steel-100">{fleet ? online.length : '--'}<span className="text-sm text-steel-500">/{fleet?.providers.length ?? 6}</span></div>
        </div>
        <div className="p-4">
          <div className="label">Models</div>
          <div className="readout mt-2 text-3xl text-heat">{fleet ? fleet.models.length : '--'}</div>
        </div>
      </div>
      <div className="px-4 py-3">
        <div className="label mb-2">Best coder candidates</div>
        {top.length === 0 && <div className="font-mono text-[12px] text-steel-500">{fleet ? 'no keys configured' : 'scanning'}</div>}
        {top.map((m, i) => (
          <div key={m.provider + m.model} className="flex items-center gap-2 py-1 font-mono text-[12px]">
            <span className="text-steel-500">{i + 1}</span>
            <Dot color={PROVIDER_COLORS[m.provider]} />
            <span className="min-w-0 flex-1 truncate text-steel-200">{shortModel(m.model)}</span>
            <span className="readout text-steel-400">{m.scores.coder}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-steel-700 px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-[0.16em] text-steel-500">
        {(fleet?.providers ?? []).map((p) => (
          <span key={p.provider} className="inline-flex items-center gap-1.5"><Dot color={p.reachable ? PROVIDER_COLORS[p.provider] : '#2c323a'} />{p.label}</span>
        ))}
      </div>
    </motion.div>
  );
}

export default function Studio() {
  const running = useStudio((s) => s.running);
  const stages = useStudio((s) => s.stages);
  const selection = useStudio((s) => s.selection);
  const files = useStudio((s) => s.files);
  const builds = useStudio((s) => s.builds);
  const messages = useStudio((s) => s.messages);
  const project = useStudio((s) => s.project);
  const projectId = useStudio((s) => s.projectId);
  const newProject = useStudio((s) => s.newProject);
  const run = useStudio((s) => s.run);
  const [side, setSide] = useState<'log' | 'scout'>('log');
  const [scene, setScene] = useState<'agents' | 'floor'>('agents');
  const scoutStatus = stages.scout.status;

  // Show the Model Scout's reasoning while it works, then return to the transcript.
  useEffect(() => {
    if (scoutStatus === 'running' || scoutStatus === 'done') setSide(running ? 'scout' : 'log');
  }, [scoutStatus, running]);

  const fileCount = Object.keys(files).length;
  const workspace = running || messages.length > 0 || fileCount > 0;
  const progress = useMemo(() => PIPELINE.filter((p) => stages[p.id]?.status === 'done').length / PIPELINE.length, [stages]);
  const last = builds[builds.length - 1];
  const build: BuildState = last ? (last.ok ? 'ok' : 'fail') : 'none';

  return (
    <div className="relative h-full">
      <AnimatePresence mode="wait">
        {!workspace ? (
          <motion.section key="hero" exit={{ opacity: 0 }} transition={{ duration: 0.3 }} className="relative isolate h-full overflow-y-auto">
            <div className="absolute inset-0 -z-10">
              <Suspense fallback={null}>
                <ForgeScene mode="hero" progress={0.15} running={false} files={9} build="none" />
              </Suspense>
            </div>
            <div className="pointer-events-none absolute inset-0 -z-10 bg-[linear-gradient(90deg,#050607_0%,rgba(5,6,7,0.86)_34%,rgba(5,6,7,0.1)_62%,transparent)]" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-48 bg-gradient-to-t from-void to-transparent" />

            <div className="flex min-h-full flex-col justify-between gap-10 px-8 py-10 lg:px-14">
              <div className="flex items-start justify-between gap-8">
                <div className="max-w-3xl">
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="label mb-6 flex items-center gap-3">
                    <span className="text-heat">01</span><span className="h-px w-12 bg-heat" /> Autonomous software foundry
                  </motion.div>
                  <h1 className="text-[clamp(2.6rem,4.6vw,4.9rem)] font-medium leading-[0.92] tracking-[-0.045em] text-steel-100">
                    <span className="block whitespace-nowrap"><Decode text="Describe a system." /></span>
                    <span className="block whitespace-nowrap text-steel-500"><Decode text="Get a verified build." delay={0.4} /><Cursor /></span>
                  </h1>
                  <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 }} className="mt-6 max-w-lg text-[15px] leading-relaxed text-steel-400">
                    Five agents pick the right model for each job, write the code, compile it with the real TypeScript and Vite toolchain, and keep repairing it until it builds clean.
                  </motion.p>
                  <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.1, duration: 0.6 }} className="mt-8 max-w-xl">
                    <PromptComposer />
                    <div className="mt-4">
                      {EXAMPLES.map((ex, i) => (
                        <button key={ex} onClick={() => run(ex)}
                          className="group flex w-full items-center gap-4 border-b border-steel-800 py-2 text-left font-mono text-[12.5px] text-steel-400 transition-colors hover:text-steel-100">
                          <span className="text-steel-500 group-hover:text-heat">{String(i + 1).padStart(2, '0')}</span>
                          <span className="flex-1 truncate">{ex}</span>
                          <Glyph kind="arrow" className="size-3 -translate-x-2 opacity-0 transition-all group-hover:translate-x-0 group-hover:text-heat group-hover:opacity-100" />
                        </button>
                      ))}
                    </div>
                  </motion.div>
                </div>
                <HeroHud />
              </div>

              <div className="grid max-w-4xl gap-px border border-steel-800 bg-steel-800 md:grid-cols-3">
                {PROCESS.map(([title, text], i) => (
                  <motion.div key={title} initial={{ opacity: 0, rotateX: -80 }} animate={{ opacity: 1, rotateX: 0 }}
                    style={{ transformPerspective: 800, transformOrigin: 'bottom' }} transition={{ delay: 1.3 + i * 0.12, duration: 0.7, ease: [0.7, 0, 0.2, 1] }}
                    className="bg-steel-950/90 p-4 backdrop-blur-sm">
                    <div className="flex items-baseline gap-3"><span className="readout text-[11px] text-heat">{String(i + 1).padStart(2, '0')}</span><span className="font-mono text-[12px] uppercase tracking-[0.2em] text-steel-100">{title}</span></div>
                    <p className="mt-2 text-xs leading-relaxed text-steel-400">{text}</p>
                  </motion.div>
                ))}
              </div>
            </div>
          </motion.section>
        ) : (
          <motion.section key="ws" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}
            className="hairline-grid relative flex h-full flex-col gap-3 p-3">
            <div className="flex items-center justify-between gap-3 px-1">
              <div className="flex min-w-0 items-baseline gap-4">
                <span className="label text-heat">Job</span>
                <h2 className="truncate text-xl font-medium tracking-tight text-steel-100">
                  <Decode key={project?.title ?? 'pending'} text={project?.title ?? (running ? 'Forging' : 'New project')} />
                </h2>
                {projectId && <span className="readout hidden text-[11px] text-steel-500 md:inline">{projectId.slice(0, 8)}</span>}
              </div>
              <div className="flex items-center gap-2">
                {project?.build_ok != null && (project.build_ok ? <Tag tone="ok">build pass</Tag> : <Tag tone="fail">build fail</Tag>)}
                {projectId && fileCount > 0 && (
                  <Button variant="outline" onClick={() => downloadProject(projectId, project?.name ?? 'project').catch((e: Error) => toast.error(e.message))}>
                    <Glyph kind="down" /> Zip
                  </Button>
                )}
                <Button variant="ghost" onClick={newProject} disabled={running}><Glyph kind="plus" /> New</Button>
              </div>
            </div>
            <PipelineTrack />
            <TelemetryHud />
            <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[400px_1fr]">
              <div className="flex min-h-0 flex-col gap-3">
                <div className="panel ticks ticks-heat relative h-60 shrink-0 overflow-hidden bg-[radial-gradient(ellipse_at_50%_40%,#111418,#050607_75%)]">
                  <Suspense fallback={null}>
                    {scene === 'agents'
                      ? <AgentGraph stages={stages} selection={selection} />
                      : <ForgeScene mode="work" progress={progress} running={running} files={fileCount} build={build} />}
                  </Suspense>
                  <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3 font-mono text-[11px] uppercase tracking-[0.18em]">
                    <div className="flex border border-steel-700 bg-steel-950/70">
                      {(['agents', 'floor'] as const).map((k) => (
                        <button key={k} onClick={() => setScene(k)}
                          className={cn('px-2 py-0.5', scene === k ? 'bg-steel-700 text-steel-100' : 'text-steel-500 hover:text-steel-200')}>{k === 'agents' ? 'Agent graph' : 'Forge floor'}</button>
                      ))}
                    </div>
                    <span className={cn(build === 'fail' ? 'text-fail' : build === 'ok' ? 'text-ok' : 'text-heat')}>
                      {build === 'fail' ? 'build fail / fixing' : build === 'ok' ? 'build pass' : running ? 'heating' : 'standby'}
                    </span>
                  </div>
                  {scene === 'floor' && <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between p-3 font-mono text-[11px] uppercase tracking-[0.18em] text-steel-400">
                    <span>blocks <span className="readout text-steel-100">{fileCount}</span></span>
                    <span>heat <span className="readout text-steel-100">{Math.round(progress * 100)}%</span></span>
                    <span>builds <span className="readout text-steel-100">{builds.length}</span></span>
                  </div>}
                </div>
                <div className="panel ticks flex min-h-0 flex-1 flex-col">
                  <div className="flex border-b border-steel-700">
                    {(['log', 'scout'] as const).map((t) => (
                      <button key={t} onClick={() => setSide(t)}
                        className={cn('relative flex-1 px-3 py-2 font-mono text-[11px] uppercase tracking-[0.18em]', side === t ? 'bg-steel-850 text-steel-100' : 'text-steel-500 hover:text-steel-200')}>
                        {side === t && <motion.span layoutId="side-tab" className="absolute inset-x-0 top-0 h-[2px] bg-heat" />}
                        {t === 'log' ? 'Transcript' : 'Model scout'}
                      </button>
                    ))}
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-4">
                    {side === 'log' ? <ChatThread /> : <ScoutPanel selection={selection} scanning={stages.scout.status === 'running'} />}
                  </div>
                  <div className="border-t border-steel-700 p-2">
                    <PromptComposer compact placeholder="request a change, e.g. add a dark/light toggle" />
                  </div>
                </div>
              </div>
              <div className="min-h-0">
                <Workbench />
              </div>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
