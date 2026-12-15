import { motion } from 'motion/react';
import type { Role, Selection } from '../lib/types';
import { PROVIDER_COLORS, PROVIDER_LABELS, shortModel } from '../lib/utils';
import { Dot, Empty, Meter, Tag } from './ui';

const ORDER: Role[] = ['coder', 'architect', 'fixer', 'classifier', 'chat'];

function Scanning() {
  return (
    <div className="flex h-full flex-col justify-center gap-2 p-4 font-mono text-[12px]">
      {['enumerate providers', 'match capability profiles', 'score per role', 'live ping top 3', 'assign primary + fallbacks'].map((s, i) => (
        <motion.div key={s} className="flex items-center gap-3 text-steel-400" initial={{ opacity: 0 }} animate={{ opacity: [0.3, 1, 0.3] }}
          transition={{ repeat: Infinity, duration: 2.2, delay: i * 0.35 }}>
          <span className="text-heat">{String(i + 1).padStart(2, '0')}</span>{s}
        </motion.div>
      ))}
    </div>
  );
}

export default function ScoutPanel({ selection, scanning }: { selection: Selection | null; scanning: boolean }) {
  if (!selection) {
    return scanning ? <Scanning /> : (
      <Empty code="SCOUT / IDLE" title="Model Scout">
        Before every project the scout lists every model your keys unlock, scores each one per agent role and live-pings the strongest.
      </Empty>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Tag tone="heat">{selection.strategy}</Tag>
        <Tag>{selection.complexity}</Tag>
        <Tag>{selection.candidates_considered} candidates</Tag>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] uppercase tracking-[0.14em] text-steel-400">
        {selection.providers.map((p) => (
          <span key={p.provider} className="inline-flex items-center gap-1.5">
            <Dot color={p.reachable ? PROVIDER_COLORS[p.provider] : undefined} />
            <span className={p.reachable ? '' : 'text-steel-500 line-through'}>{p.label}</span>
          </span>
        ))}
      </div>
      <div className="divide-y divide-steel-800 border-y border-steel-800">
        {ORDER.map((role, i) => {
          const rc = selection.roles[role];
          if (!rc) return null;
          const c = rc.primary;
          return (
            <motion.div key={role} className="py-3" initial={{ opacity: 0, rotateX: -60 }} animate={{ opacity: 1, rotateX: 0 }}
              style={{ transformPerspective: 600, transformOrigin: 'top' }} transition={{ delay: i * 0.08, duration: 0.5, ease: [0.7, 0, 0.2, 1] }}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="label text-steel-300">{rc.label}</span>
                {c && <span className="readout text-xl leading-none text-heat">{c.score}</span>}
              </div>
              <div className="mt-1 truncate font-mono text-[13px] text-steel-100" title={c?.model}>{c ? shortModel(c.model) : 'none available'}</div>
              {c && (
                <>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Tag><Dot color={PROVIDER_COLORS[c.provider]} />{PROVIDER_LABELS[c.provider]}</Tag>
                    {c.verified && <Tag tone="ok">live</Tag>}
                    {c.latency != null && <Tag tone="ice">{c.latency.toFixed(2)}s</Tag>}
                    {c.profile.open_source && <Tag tone="warn">open weights</Tag>}
                    {c.free && <Tag tone="ok">free</Tag>}
                  </div>
                  <Meter className="mt-2" value={c.score} max={100} segments={24} showValue={false} />
                  <p className="mt-2 text-[12px] leading-relaxed text-steel-400">{rc.reason}</p>
                  {rc.fallbacks.length > 0 && (
                    <div className="mt-1 font-mono text-[11px] text-steel-500">
                      fallback: {rc.fallbacks.map((f) => `${shortModel(f.model)} [${PROVIDER_LABELS[f.provider]}]`).join(' / ')}
                    </div>
                  )}
                </>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
