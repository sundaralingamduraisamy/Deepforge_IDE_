import { motion, useSpring, useTransform } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { estimateCost } from '../lib/telemetry';
import { cn, shortModel } from '../lib/utils';
import { useStudio } from '../store/studio';

/* Cockpit strip: live gauges for throughput, latency, tokens, cost and build health. */

const ARC = 240; // degrees swept by a gauge
const R = 26;

function polar(deg: number, r = R) {
  const a = ((deg - 90 - ARC / 2) * Math.PI) / 180;
  return [32 + r * Math.cos(a), 32 + r * Math.sin(a)] as const;
}

function arcPath(from: number, to: number, r = R) {
  const [x1, y1] = polar(from, r);
  const [x2, y2] = polar(to, r);
  return `M ${x1} ${y1} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

function Gauge({ label, value, max, unit, format, tone = 'heat', redline }: {
  label: string; value: number; max: number; unit: string; format: (v: number) => string; tone?: 'heat' | 'ice' | 'ok' | 'fail'; redline?: number;
}) {
  const spring = useSpring(0, { stiffness: 90, damping: 16 });
  useEffect(() => { spring.set(Math.max(0, Math.min(1, value / max))); }, [value, max, spring]);
  const sweep = useTransform(spring, (v) => arcPath(0, Math.max(0.5, v * ARC)));
  const needle = useTransform(spring, (v) => `rotate(${v * ARC - ARC / 2} 32 32)`);
  const color = { heat: '#ff5b14', ice: '#a8e6ff', ok: '#6ee7a8', fail: '#ff4d5e' }[tone];
  const ticks = useMemo(() => Array.from({ length: 13 }, (_, i) => (i / 12) * ARC), []);
  return (
    <div className="flex items-center gap-2.5 px-3">
      <svg viewBox="0 0 64 64" className="size-14 shrink-0 overflow-visible">
        <path d={arcPath(0, ARC)} stroke="#20252c" strokeWidth="4" fill="none" />
        {redline != null && <path d={arcPath(redline * ARC, ARC)} stroke="#ff4d5e" strokeOpacity="0.45" strokeWidth="4" fill="none" />}
        {ticks.map((d, i) => {
          const [x1, y1] = polar(d, R - 5);
          const [x2, y2] = polar(d, R - (i % 3 === 0 ? 9 : 7));
          return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#4a525d" strokeWidth="0.8" />;
        })}
        <motion.path d={sweep} stroke={color} strokeWidth="4" fill="none" style={{ filter: `drop-shadow(0 0 3px ${color})` }} />
        <motion.g transform={needle}>
          <line x1="32" y1="32" x2="32" y2="12" stroke="#e6eaee" strokeWidth="1.2" />
        </motion.g>
        <circle cx="32" cy="32" r="2.6" fill="#0c0e11" stroke="#9aa3ad" strokeWidth="0.8" />
      </svg>
      <div className="min-w-0">
        <div className="label text-[10.5px]">{label}</div>
        <div className="readout text-lg leading-tight text-steel-100">{format(value)}<span className="ml-1 text-[11px] text-steel-500">{unit}</span></div>
      </div>
    </div>
  );
}

function Spark({ data }: { data: number[] }) {
  const max = Math.max(1, ...data);
  const pts = data.map((v, i) => `${(i / Math.max(1, data.length - 1)) * 120},${30 - (v / max) * 26}`).join(' ');
  return (
    <svg viewBox="0 0 120 32" className="h-8 w-28" preserveAspectRatio="none">
      <polyline points={`0,32 ${pts} 120,32`} fill="rgba(255,91,20,0.12)" stroke="none" />
      <polyline points={pts} fill="none" stroke="#ff5b14" strokeWidth="1.2" />
    </svg>
  );
}

export default function TelemetryHud() {
  const streaming = useStudio((s) => s.streaming);
  const calls = useStudio((s) => s.calls);
  const builds = useStudio((s) => s.builds);
  const selection = useStudio((s) => s.selection);
  const running = useStudio((s) => s.running);
  const prev = useRef<{ chars: number; at: number } | null>(null);
  const [tps, setTps] = useState(0);
  const [history, setHistory] = useState<number[]>(() => Array(30).fill(0));

  // Throughput from the growth of the streamed text (about 4 characters per token).
  useEffect(() => {
    if (!streaming) { prev.current = null; return; }
    const p = prev.current;
    if (p && streaming.chars >= p.chars && streaming.at > p.at) {
      const rate = (streaming.chars - p.chars) / 4 / ((streaming.at - p.at) / 1000);
      setTps((t) => t * 0.5 + rate * 0.5);
    }
    prev.current = { chars: streaming.chars, at: streaming.at };
  }, [streaming]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setHistory((h) => [...h.slice(1), running && useStudio.getState().streaming ? tps : 0]);
      if (!useStudio.getState().streaming) setTps((t) => t * 0.6);
    }, 500);
    return () => window.clearInterval(id);
  }, [running, tps]);

  const last = calls[calls.length - 1];
  const tokens = calls.reduce((s, c) => s + c.input_tokens + c.output_tokens, 0);
  const cost = estimateCost(calls, selection);
  const lastBuild = builds[builds.length - 1];
  const health = builds.length ? builds.filter((b) => b.ok).length / builds.length : 0;

  return (
    <div className="panel ticks flex items-center overflow-x-auto py-1.5 [&>*+*]:border-l [&>*+*]:border-steel-700">
      <div className="flex shrink-0 items-center gap-3 px-3">
        <div>
          <div className="label text-[10.5px]">Throughput</div>
          <Spark data={history} />
        </div>
      </div>
      <Gauge label="Speed" value={tps} max={400} unit="tok/s" format={(v) => Math.round(v).toString()} redline={0.85} />
      <Gauge label="Latency" value={last?.latency ?? 0} max={30} unit="s" format={(v) => v.toFixed(1)} tone="ice" redline={0.66} />
      <Gauge label="Tokens" value={tokens} max={60000} unit="tok" format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v))} />
      <Gauge label="Est. cost" value={cost} max={0.5} unit="usd" format={(v) => `$${v.toFixed(v < 0.01 ? 4 : 3)}`} tone="ok" />
      <Gauge label="Build" value={health * 100} max={100} unit={lastBuild ? (lastBuild.ok ? 'pass' : 'fail') : 'n/a'} format={(v) => `${Math.round(v)}%`}
        tone={lastBuild && !lastBuild.ok ? 'fail' : 'ok'} />
      <div className="min-w-0 flex-1 px-3">
        <div className="label text-[10.5px]">Active model</div>
        <div className={cn('truncate font-mono text-[13px]', streaming ? 'text-heat' : 'text-steel-300')}>
          {last ? `${last.provider} / ${shortModel(last.model)}` : '--'}
        </div>
        <div className="font-mono text-[11px] text-steel-500">{calls.length} calls{calls.some((c) => c.fallback_used) ? ' / fallback used' : ''}</div>
      </div>
    </div>
  );
}
