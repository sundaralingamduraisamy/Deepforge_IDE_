import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { StageStatus } from '../lib/types';
import { cn, formatDuration } from '../lib/utils';
import { PIPELINE, useStudio } from '../store/studio';

const STATUS_TEXT: Record<StageStatus, string> = { idle: 'wait', running: 'run', done: 'ok', error: 'err', skipped: 'skip' };

export default function PipelineTrack() {
  const stages = useStudio((s) => s.stages);
  const running = useStudio((s) => s.running);
  const startedAt = useStudio((s) => s.startedAt);
  const finishedAt = useStudio((s) => s.finishedAt);
  const streaming = useStudio((s) => s.streaming);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [running]);

  const elapsed = startedAt ? (finishedAt ?? now) - startedAt : 0;
  const active = PIPELINE.map((p) => stages[p.id]).find((s) => s?.status === 'running');

  return (
    <div className="panel ticks">
      <div className="flex items-center justify-between gap-4 border-b border-steel-700 px-4 py-2">
        <div className="flex min-w-0 items-center gap-3">
          <span className="readout text-[11px] text-heat">PIPE</span>
          <span className="truncate font-mono text-[12px] text-steel-200">
            {active?.message ?? (running ? 'starting' : finishedAt ? 'run complete' : 'awaiting request')}
          </span>
          {streaming && running && <span className="readout shrink-0 text-[11px] text-heat">{(streaming.chars / 1000).toFixed(1)}k chars rx</span>}
        </div>
        <span className="readout text-sm text-steel-100">T+{formatDuration(elapsed)}</span>
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${PIPELINE.length}, minmax(0, 1fr))` }}>
        {PIPELINE.map((p, i) => {
          const st = stages[p.id]?.status ?? 'idle';
          return (
            <div key={p.id} className={cn('relative overflow-hidden border-r border-steel-700 px-3 py-2.5 last:border-r-0', st === 'running' && 'bg-heat/[0.06]')}>
              <div className="flex items-baseline justify-between gap-2">
                <span className={cn('readout text-[11px]', st === 'idle' ? 'text-steel-500' : 'text-steel-400')}>{String(i + 1).padStart(2, '0')}</span>
                <span className={cn('readout text-[10.5px] uppercase tracking-[0.18em]',
                  st === 'done' && 'text-ok', st === 'running' && 'text-heat', st === 'error' && 'text-fail', (st === 'idle' || st === 'skipped') && 'text-steel-500')}>
                  {STATUS_TEXT[st]}
                </span>
              </div>
              <div className={cn('mt-1 truncate font-mono text-[12px] uppercase tracking-[0.14em]', st === 'idle' ? 'text-steel-500' : 'text-steel-100')}>{p.label}</div>
              <div className="relative mt-2 h-[3px] bg-steel-800">
                <motion.div className={cn('absolute inset-y-0 left-0', st === 'error' ? 'bg-fail' : st === 'done' ? 'bg-steel-200' : 'bg-heat')}
                  initial={false} animate={{ width: st === 'done' || st === 'error' ? '100%' : st === 'running' ? '60%' : '0%' }} transition={{ duration: 0.6, ease: [0.7, 0, 0.2, 1] }} />
                {st === 'running' && (
                  <motion.div className="absolute inset-y-0 w-6 bg-heat-soft" animate={{ left: ['-10%', '100%'] }} transition={{ repeat: Infinity, duration: 1.1, ease: 'linear' }} />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
