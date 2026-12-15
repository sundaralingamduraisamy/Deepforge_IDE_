import { useEffect, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { Dot, Empty, PageHead, Panel, PanelHeader, Readout, Tag } from '../components/ui';
import { api } from '../lib/api';
import type { MetricsSummary } from '../lib/types';
import { PROVIDER_COLORS, PROVIDER_LABELS, shortModel } from '../lib/utils';

const AXIS = { fill: '#6f7884', fontSize: 10, fontFamily: 'Geist Mono Variable, monospace' };
const tooltipStyle = {
  contentStyle: { background: '#08090b', border: '1px solid #2c323a', borderRadius: 0, fontSize: 11, fontFamily: 'Geist Mono Variable, monospace' },
  labelStyle: { color: '#e6eaee' },
  itemStyle: { color: '#c5ccd3' },
};

export default function Metrics() {
  const [m, setM] = useState<MetricsSummary | null>(null);

  useEffect(() => {
    const load = () => api.metrics().then(setM).catch((e: Error) => toast.error(e.message));
    void load();
    const id = window.setInterval(load, 10000);
    return () => window.clearInterval(id);
  }, []);

  if (!m) return <div className="label grid h-full place-items-center">Loading telemetry</div>;
  if (m.totals.calls === 0) {
    return <Empty code="TLM / 0" title="No runs yet">Telemetry fills with real token, latency and build data once you build something.</Empty>;
  }

  const t = m.totals;
  const p = m.projects;
  const successRate = t.calls ? (t.ok / t.calls) * 100 : 0;
  const buildRate = p.built_ok + p.built_failed ? (p.built_ok / (p.built_ok + p.built_failed)) * 100 : 0;
  const modelData = m.by_model.map((r) => ({ name: shortModel(r.model), tokens: r.tokens ?? 0, provider: r.provider }));
  const roleData = m.by_role.map((r) => ({ role: r.role, latency: Number(r.avg_latency.toFixed(2)) }));
  const timeline = [...m.recent].reverse().map((r, i) => ({ i, latency: Number(r.latency.toFixed(2)), tokens: r.input_tokens + r.output_tokens }));
  const outcomes = [
    { name: 'Pass first try', value: p.first_try_ok, cls: 'bg-ok' },
    { name: 'Pass after auto-fix', value: Math.max(0, p.built_ok - p.first_try_ok), cls: 'bg-heat' },
    { name: 'Still failing', value: p.built_failed, cls: 'bg-fail' },
  ];
  const outTotal = outcomes.reduce((a, b) => a + b.value, 0) || 1;

  return (
    <div className="h-full overflow-y-auto p-6 lg:p-8">
      <PageHead index="04" title="Telemetry">Every agent call and every build, recorded locally. Refreshes every 10 seconds.</PageHead>

      <div className="mb-4 grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Readout index="T1" label="LLM calls" value={t.calls} />
        <Readout index="T2" label="Call success" value={successRate} decimals={1} suffix="%" delay={0.05} />
        <Readout index="T3" label="Tokens" value={t.input_tokens + t.output_tokens} delay={0.1} />
        <Readout index="T4" label="Avg latency s" value={t.avg_latency} decimals={2} delay={0.15} />
        <Readout index="T5" label="Build pass" value={buildRate} decimals={1} suffix="%" delay={0.2} accent />
        <Readout index="T6" label="Fallbacks" value={t.fallbacks} delay={0.25} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel className="xl:col-span-2">
          <PanelHeader index="A" title="Tokens by model" />
          <div className="h-64 p-3">
            <ResponsiveContainer>
              <BarChart data={modelData} margin={{ left: 0, right: 8 }}>
                <CartesianGrid stroke="#161a1f" vertical={false} />
                <XAxis dataKey="name" tick={AXIS} interval={0} height={30} axisLine={{ stroke: '#2c323a' }} tickLine={false} />
                <YAxis tick={AXIS} axisLine={false} tickLine={false} />
                <Tooltip {...tooltipStyle} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
                <Bar dataKey="tokens" animationDuration={1200} maxBarSize={36}>
                  {modelData.map((d) => <Cell key={d.name} fill={PROVIDER_COLORS[d.provider] ?? '#9aa3ad'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-4 border-t border-steel-800 px-4 py-2 font-mono text-[11px] uppercase tracking-[0.14em] text-steel-400">
            {[...new Set(modelData.map((d) => d.provider))].map((prov) => <span key={prov} className="inline-flex items-center gap-1.5"><Dot color={PROVIDER_COLORS[prov]} />{PROVIDER_LABELS[prov]}</span>)}
          </div>
        </Panel>

        <Panel heat>
          <PanelHeader index="B" title="Build outcomes" meta={`${p.total} jobs / avg ${p.avg_fix_attempts.toFixed(1)} fixes`} />
          <div className="p-4">
            <div className="flex h-10 gap-[2px]">
              {outcomes.filter((o) => o.value).map((o) => (
                <div key={o.name} className={o.cls} style={{ width: `${(o.value / outTotal) * 100}%` }} />
              ))}
            </div>
            <div className="mt-5 space-y-3">
              {outcomes.map((o) => (
                <div key={o.name} className="flex items-baseline gap-3 border-b border-steel-800 pb-2">
                  <span className={`inline-block size-2 ${o.cls}`} />
                  <span className="flex-1 font-mono text-[12px] uppercase tracking-[0.14em] text-steel-300">{o.name}</span>
                  <span className="readout text-2xl text-steel-100">{o.value}</span>
                  <span className="readout w-12 text-right text-[12px] text-steel-500">{Math.round((o.value / outTotal) * 100)}%</span>
                </div>
              ))}
            </div>
          </div>
        </Panel>

        <Panel className="xl:col-span-2">
          <PanelHeader index="C" title="Latency and tokens per call" meta="oldest to newest" />
          <div className="h-56 p-3">
            <ResponsiveContainer>
              <AreaChart data={timeline}>
                <CartesianGrid stroke="#161a1f" vertical={false} />
                <XAxis dataKey="i" hide />
                <YAxis yAxisId="l" tick={AXIS} axisLine={false} tickLine={false} />
                <YAxis yAxisId="t" orientation="right" tick={AXIS} axisLine={false} tickLine={false} />
                <Tooltip {...tooltipStyle} />
                <Area yAxisId="t" type="step" dataKey="tokens" stroke="#4a525d" fill="#4a525d" fillOpacity={0.15} animationDuration={1400} />
                <Area yAxisId="l" type="step" dataKey="latency" stroke="#ff5b14" fill="#ff5b14" fillOpacity={0.12} strokeWidth={1.5} animationDuration={1400} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel>
          <PanelHeader index="D" title="Latency by agent" meta="seconds" />
          <div className="h-56 p-3">
            <ResponsiveContainer>
              <BarChart data={roleData} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" tick={AXIS} axisLine={{ stroke: '#2c323a' }} tickLine={false} />
                <YAxis type="category" dataKey="role" tick={{ ...AXIS, fill: '#c5ccd3' }} width={70} axisLine={false} tickLine={false} />
                <Tooltip {...tooltipStyle} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
                <Bar dataKey="latency" fill="#9aa3ad" maxBarSize={14} animationDuration={1200} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel className="xl:col-span-3">
          <PanelHeader index="E" title="Recent agent calls" />
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left font-mono text-[12px]">
              <thead className="sticky top-0 bg-steel-900 text-[10.5px] uppercase tracking-[0.18em] text-steel-500">
                <tr className="border-b border-steel-700"><th className="py-2 pl-4 font-normal">Time</th><th className="font-normal">Agent</th><th className="font-normal">Model</th><th className="font-normal">Latency</th><th className="font-normal">Tokens</th><th className="font-normal">Status</th></tr>
              </thead>
              <tbody>
                {m.recent.map((r, i) => (
                  <tr key={i} className="border-b border-steel-800">
                    <td className="py-1.5 pl-4 text-steel-500">{new Date(r.created_at * 1000).toLocaleTimeString([], { hour12: false })}</td>
                    <td className="uppercase tracking-[0.1em] text-steel-300">{r.role}</td>
                    <td className="text-steel-100">{shortModel(r.model)} <span className="text-steel-500">/ {PROVIDER_LABELS[r.provider]}</span></td>
                    <td className="text-steel-300">{r.latency.toFixed(2)}s</td>
                    <td className="text-steel-300">{(r.input_tokens + r.output_tokens).toLocaleString()}</td>
                    <td>{r.success ? <Tag tone="ok">ok{r.fallback_used ? ' / fallback' : ''}</Tag> : <Tag tone="fail">failed</Tag>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}
