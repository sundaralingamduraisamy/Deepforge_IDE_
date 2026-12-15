import { motion } from 'motion/react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import ScoutPanel from '../components/ScoutPanel';
import StrategyPicker from '../components/StrategyPicker';
import { Button, Dot, Empty, Glyph, Meter, PageHead, Panel, PanelHeader, Tag } from '../components/ui';
import { api } from '../lib/api';
import type { CatalogModel, ProviderInfo, Selection } from '../lib/types';
import { cn, PROVIDER_COLORS, PROVIDER_LABELS, shortModel } from '../lib/utils';
import { useStudio } from '../store/studio';

const ModelMap = lazy(() => import('../three/ModelMap'));

export default function Models() {
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [models, setModels] = useState<CatalogModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [picked, setPicked] = useState<CatalogModel | null>(null);
  const [trial, setTrial] = useState('An analytics dashboard with login, charts and a REST API');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [scouting, setScouting] = useState(false);
  const strategy = useStudio((s) => s.strategy);

  const load = useCallback((refresh = false) => {
    setLoading(true);
    api.models(refresh)
      .then((r) => {
        setProviders(r.providers);
        setModels(r.models);
        setPicked((p) => p ?? [...r.models].sort((a, b) => b.scores.coder - a.scores.coder)[0] ?? null);
      })
      .catch((e: Error) => toast.error(e.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => load(), [load]);

  const filtered = useMemo(() => models.filter((m) =>
    (!onlyOpen || m.profile.open_source) && `${m.model} ${m.profile.family} ${m.provider}`.toLowerCase().includes(query.toLowerCase())), [models, query, onlyOpen]);

  const runScout = () => {
    setScouting(true);
    setSelection(null);
    api.scout(trial, strategy).then(setSelection).catch((e: Error) => toast.error(e.message)).finally(() => setScouting(false));
  };

  return (
    <div className="h-full overflow-y-auto p-6 lg:p-8">
      <PageHead index="02" title="Model Arena"
        action={<Button variant="outline" onClick={() => load(true)} loading={loading}><Glyph kind="refresh" /> Rescan</Button>}>
        Every model your keys can reach right now, placed in capability space. Drag to orbit, click a block to inspect it.
      </PageHead>

      <div className="mb-4 grid grid-cols-2 gap-px border border-steel-700 bg-steel-700 md:grid-cols-3 xl:grid-cols-6">
        {providers.map((p, i) => (
          <motion.div key={p.provider} initial={{ opacity: 0, rotateY: -60 }} animate={{ opacity: 1, rotateY: 0 }} style={{ transformPerspective: 600 }}
            transition={{ delay: i * 0.06, duration: 0.5 }} className="bg-steel-900 p-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 font-mono text-[12px] uppercase tracking-[0.16em] text-steel-100"><Dot color={PROVIDER_COLORS[p.provider]} />{p.label}</span>
              <span className={cn('readout text-[10.5px] uppercase tracking-[0.18em]', p.reachable ? 'text-ok' : p.configured ? 'text-fail' : 'text-steel-500')}>
                {p.reachable ? 'online' : p.configured ? 'error' : 'no key'}
              </span>
            </div>
            <div className="mt-2 truncate font-mono text-[11px] text-steel-500" title={p.error}>
              {p.reachable ? <><span className="readout text-lg text-steel-100">{p.model_count}</span> models</> : p.configured ? p.error || 'unreachable' : 'add in settings'}
            </div>
          </motion.div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[1fr_400px]">
        <Panel heat className="relative h-[460px] overflow-hidden">
          <PanelHeader index="MAP" title="Capability space" meta="x coding / y reasoning / z speed / size context" />
          <div className="absolute inset-x-0 bottom-0 top-[41px]">
            {models.length ? (
              <Suspense fallback={<div className="label p-4">Loading 3D</div>}>
                <ModelMap models={filtered} picked={picked} onPick={setPicked} />
              </Suspense>
            ) : !loading && <Empty code="MAP / EMPTY" title="No models found">Add an API key in Settings (a free Groq key is enough) or start Ollama locally.</Empty>}
          </div>
          <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap gap-3 font-mono text-[10.5px] uppercase tracking-[0.16em] text-steel-400">
            {[...new Set(models.map((m) => m.provider))].map((prov) => <span key={prov} className="inline-flex items-center gap-1.5"><Dot color={PROVIDER_COLORS[prov]} />{PROVIDER_LABELS[prov]}</span>)}
          </div>
        </Panel>

        <Panel>
          <PanelHeader index="INS" title="Inspector" meta={picked?.profile.family} />
          {picked ? (
            <div className="p-4">
              <div className="font-mono text-sm text-steel-100">{shortModel(picked.model)}</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <Tag><Dot color={PROVIDER_COLORS[picked.provider]} />{PROVIDER_LABELS[picked.provider]}</Tag>
                {picked.profile.open_source && <Tag tone="warn">open weights</Tag>}
                {picked.free && <Tag tone="ok">free</Tag>}
                <Tag tone="ice">{picked.profile.context_k}k ctx</Tag>
              </div>
              <div className="mt-5 space-y-2">
                <div className="label">Profile</div>
                <Meter label="coding" value={picked.profile.coding} />
                <Meter label="reason" value={picked.profile.reasoning} />
                <Meter label="speed" value={picked.profile.speed} tone="ice" />
                <Meter label="cost save" value={picked.free ? 10 : Math.max(0, 10 - picked.profile.cost * 3.3)} tone="ok" />
              </div>
              <div className="mt-5 space-y-2">
                <div className="label">Role score / 100</div>
                {(['coder', 'architect', 'fixer', 'classifier'] as const).map((r) => (
                  <Meter key={r} label={r} value={picked.scores[r]} max={100} />
                ))}
              </div>
            </div>
          ) : <Empty code="INS / NONE" title="Pick a model" />}
        </Panel>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1fr_400px]">
        <Panel>
          <PanelHeader index="IDX" title="Model index" meta={`${filtered.length} of ${models.length}`}
            action={
              <div className="flex items-center gap-2">
                <button onClick={() => setOnlyOpen((v) => !v)}
                  className={cn('border px-2 py-1 font-mono text-[10.5px] uppercase tracking-[0.16em]', onlyOpen ? 'border-heat text-heat' : 'border-steel-700 text-steel-400 hover:text-steel-200')}>
                  open weights
                </button>
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="filter" className="field w-36 py-1" />
              </div>
            } />
          <div className="max-h-[520px] overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 bg-steel-900 font-mono text-[10.5px] uppercase tracking-[0.18em] text-steel-500">
                <tr className="border-b border-steel-700"><th className="py-2 pl-4 font-normal">Model</th><th className="font-normal">Provider</th><th className="w-36 font-normal">Coder</th><th className="w-36 font-normal">Architect</th><th className="pr-4 font-normal">Ping</th></tr>
              </thead>
              <tbody>
                {filtered.map((m) => {
                  const on = picked?.model === m.model && picked.provider === m.provider;
                  return (
                    <tr key={m.provider + m.model} onClick={() => setPicked(m)}
                      className={cn('cursor-pointer border-b border-steel-800 transition-colors hover:bg-steel-850', on && 'bg-steel-850 shadow-[inset_2px_0_0_var(--color-heat)]')}>
                      <td className="py-2 pl-4">
                        <div className="font-mono text-[13px] text-steel-100">{shortModel(m.model)}</div>
                        <div className="font-mono text-[11px] text-steel-500">{m.profile.family}{m.profile.open_source ? ' / open' : ''}{m.free ? ' / free' : ''}</div>
                      </td>
                      <td><span className="inline-flex items-center gap-1.5 font-mono text-[12px] text-steel-300"><Dot color={PROVIDER_COLORS[m.provider]} />{PROVIDER_LABELS[m.provider]}</span></td>
                      <td className="pr-4"><Meter value={m.scores.coder} max={100} segments={12} /></td>
                      <td className="pr-4"><Meter value={m.scores.architect} max={100} segments={12} tone="ice" /></td>
                      <td className="pr-4">{m.verified == null ? <span className="font-mono text-steel-500">--</span> : m.verified ? <Tag tone="ok">{m.latency?.toFixed(2)}s</Tag> : <Tag tone="fail">fail</Tag>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel>
          <PanelHeader index="SIM" title="Scout simulator" meta="which models a request would get" />
          <div className="p-4">
            <textarea value={trial} onChange={(e) => setTrial(e.target.value)} rows={3} className="field resize-none" />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <StrategyPicker compact id="strategy-sim" />
              <Button onClick={runScout} loading={scouting} disabled={!trial.trim()}>Run scout</Button>
            </div>
            {(selection || scouting) && <div className="mt-4"><ScoutPanel selection={selection} scanning={scouting} /></div>}
          </div>
        </Panel>
      </div>
    </div>
  );
}
