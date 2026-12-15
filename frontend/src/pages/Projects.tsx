import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Dot, Empty, Glyph, PageHead, Tag, TiltCard } from '../components/ui';
import { api, downloadProject } from '../lib/api';
import type { Project } from '../lib/types';
import { PROVIDER_COLORS, shortModel, timeAgo } from '../lib/utils';
import { useStudio } from '../store/studio';

/* A file-count bar: one cell per generated file. */
function Blocks({ n, ok }: { n: number; ok: boolean | null }) {
  return (
    <div className="flex flex-wrap gap-[3px]">
      {Array.from({ length: Math.min(n, 40) }, (_, i) => (
        <motion.span key={i} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ delay: 0.2 + i * 0.02 }}
          className={ok === false ? 'h-3 w-1.5 bg-fail/70' : i === n - 1 ? 'h-3 w-1.5 bg-heat' : 'h-3 w-1.5 bg-steel-600'} />
      ))}
    </div>
  );
}

export default function Projects() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const openProject = useStudio((s) => s.openProject);
  const navigate = useNavigate();

  const load = () => api.projects().then(setProjects).catch((e: Error) => { toast.error(e.message); setProjects([]); });
  useEffect(() => { void load(); }, []);

  const open = async (id: string) => {
    try {
      await openProject(id);
      navigate('/');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const remove = async (p: Project) => {
    if (!window.confirm(`Delete "${p.title ?? p.name}"? This cannot be undone.`)) return;
    await api.deleteProject(p.id);
    toast.success('Project deleted');
    void load();
  };

  return (
    <div className="h-full overflow-y-auto p-6 lg:p-8">
      <PageHead index="03" title="Projects">Everything the forge has built. Open one to keep changing it with follow-up requests.</PageHead>
      {projects && projects.length === 0 && <Empty code="JOBS / 0" title="No projects yet">Go to the Studio and describe your first app.</Empty>}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {projects?.map((p, i) => {
          const coder = p.selection?.roles?.coder?.primary;
          return (
            <motion.div key={p.id} initial={{ opacity: 0, y: 30, rotateX: -40 }} animate={{ opacity: 1, y: 0, rotateX: 0 }}
              style={{ transformPerspective: 900 }} transition={{ delay: i * 0.06, duration: 0.6, ease: [0.7, 0, 0.2, 1] }}>
              <TiltCard className="panel ticks group h-full hover:border-steel-500">
                <div className="flex items-center justify-between border-b border-steel-700 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.16em]">
                  <span className="text-steel-500">#{String(i + 1).padStart(3, '0')} / {p.id.slice(0, 8)}</span>
                  {p.build_ok == null ? <span className="text-steel-400">{p.intent ?? p.status}</span>
                    : p.build_ok ? <span className="flex items-center gap-1.5 text-ok"><Dot tone="ok" />pass</span>
                    : <span className="flex items-center gap-1.5 text-fail"><Dot tone="fail" />fail</span>}
                </div>
                <div className="p-4" style={{ transform: 'translateZ(30px)' }}>
                  <h3 className="truncate text-lg font-medium tracking-tight text-steel-100">{p.title ?? p.name}</h3>
                  <p className="mt-1 line-clamp-2 min-h-[2.5em] text-xs text-steel-400">{p.prompt}</p>
                  <div className="mt-4"><Blocks n={p.file_count} ok={p.build_ok} /></div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <Tag>{p.file_count} files</Tag>
                    {p.fix_attempts > 0 && <Tag tone="warn">{p.fix_attempts} fix</Tag>}
                    {coder && <Tag><Dot color={PROVIDER_COLORS[coder.provider]} />{shortModel(coder.model)}</Tag>}
                    <span className="ml-auto font-mono text-[11px] text-steel-500">{timeAgo(p.updated_at)}</span>
                  </div>
                </div>
                <div className="flex border-t border-steel-700">
                  <button onClick={() => open(p.id)} className="flex flex-1 items-center justify-center gap-2 py-2.5 font-mono text-[11px] uppercase tracking-[0.18em] text-steel-200 transition-colors hover:bg-heat hover:text-black">
                    Open <Glyph kind="arrow" className="size-3" />
                  </button>
                  {p.file_count > 0 && (
                    <button onClick={() => downloadProject(p.id, p.name).catch((e: Error) => toast.error(e.message))} className="border-l border-steel-700 px-4 text-steel-400 hover:text-heat" title="Download ZIP">
                      <Glyph kind="down" />
                    </button>
                  )}
                  <button onClick={() => remove(p)} className="border-l border-steel-700 px-4 text-steel-500 hover:text-fail" title="Delete"><Glyph kind="x" /></button>
                </div>
              </TiltCard>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
