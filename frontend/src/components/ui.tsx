import { animate, motion, useInView, useMotionValue, useTransform } from 'motion/react';
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '../lib/utils';

/* Panel: machined steel plate with corner ticks. */
export function Panel({ className, children, heat = false, ...rest }: { className?: string; children: ReactNode; heat?: boolean } & HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('panel ticks', heat && 'ticks-heat', className)} {...rest}>
      {children}
    </div>
  );
}

export function PanelHeader({ index, title, meta, action, className }: { index?: string; title: string; meta?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center justify-between gap-3 border-b border-steel-700 px-4 py-2.5', className)}>
      <div className="flex min-w-0 items-baseline gap-3">
        {index && <span className="readout text-[11px] text-heat">{index}</span>}
        <span className="truncate font-mono text-[12px] uppercase tracking-[0.2em] text-steel-100">{title}</span>
        {meta && <span className="truncate font-mono text-[11px] text-steel-500">{meta}</span>}
      </div>
      {action}
    </div>
  );
}

/* Page header used by every route: index, decoded title, one-line description. */
export function PageHead({ index, title, children, action }: { index: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-steel-700 pb-5">
      <div>
        <div className="label mb-2 flex items-center gap-3"><span className="text-heat">{index}</span><span className="h-px w-10 bg-steel-600" /><span>DeepForge</span></div>
        <h1 className="font-sans text-4xl font-medium tracking-[-0.03em] text-steel-100 md:text-5xl"><Decode text={title} /></h1>
        {children && <p className="mt-2 max-w-2xl text-sm text-steel-400">{children}</p>}
      </div>
      {action}
    </header>
  );
}

const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/<>[]=+-_';

/* Characters resolve from noise into the final text. Time-based, so a slow frame never stalls it. */
export function Decode({ text, className, delay = 0, duration = 0.7 }: { text: string; className?: string; delay?: number; duration?: number }) {
  const [out, setOut] = useState(text);
  useEffect(() => {
    let raf = 0;
    const start = performance.now() + delay * 1000;
    const tick = (now: number) => {
      const p = Math.max(0, (now - start) / (duration * 1000));
      const locked = Math.floor(p * text.length);
      const f = Math.floor(now / 50);
      setOut(text.split('').map((ch, i) => (ch === ' ' || i < locked ? ch : GLYPHS[(i * 7 + f * 13) % GLYPHS.length])).join(''));
      if (locked < text.length) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, delay, duration]);
  return <span className={className} aria-label={text}>{out}</span>;
}

export function Cursor({ className }: { className?: string }) {
  return <span className={cn('ml-1 inline-block h-[0.9em] w-[0.5em] translate-y-[0.1em] animate-blink bg-heat', className)} />;
}

type Variant = 'primary' | 'ghost' | 'outline' | 'danger';

export function Button({ variant = 'primary', loading, className, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-heat text-black hover:bg-heat-soft',
    ghost: 'text-steel-300 hover:bg-steel-800 hover:text-steel-100',
    outline: 'border border-steel-600 text-steel-200 hover:border-steel-300 hover:text-white',
    danger: 'border border-fail/40 text-fail hover:bg-fail/10',
  };
  return (
    <button
      className={cn('inline-flex items-center justify-center gap-2 px-4 py-2 font-mono text-[12px] font-medium uppercase tracking-[0.16em] transition-colors duration-200 disabled:border disabled:border-steel-600 disabled:bg-steel-850 disabled:text-steel-400', styles[variant], className)}
      disabled={loading || rest.disabled}
      {...rest}
    >
      {loading && <span className="size-1.5 animate-pulse bg-current" />}
      {children}
    </button>
  );
}

export type Tone = 'steel' | 'heat' | 'ok' | 'fail' | 'warn' | 'ice';

export function Tag({ children, tone = 'steel', className, title }: { children: ReactNode; tone?: Tone; className?: string; title?: string }) {
  const tones: Record<Tone, string> = {
    steel: 'border-steel-600 text-steel-300',
    heat: 'border-heat/50 text-heat',
    ok: 'border-ok/40 text-ok',
    fail: 'border-fail/50 text-fail',
    warn: 'border-warn/40 text-warn',
    ice: 'border-ice/40 text-ice',
  };
  return (
    <span title={title} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap border px-1.5 py-px font-mono text-[11px] uppercase tracking-[0.12em]', tones[tone], className)}>
      {children}
    </span>
  );
}

export function Dot({ tone = 'steel', pulse = false, color }: { tone?: Tone; pulse?: boolean; color?: string }) {
  const c: Record<Tone, string> = { steel: 'bg-steel-500', heat: 'bg-heat', ok: 'bg-ok', fail: 'bg-fail', warn: 'bg-warn', ice: 'bg-ice' };
  return <span className={cn('inline-block size-1.5 shrink-0', !color && c[tone], pulse && 'animate-pulse')} style={color ? { background: color } : undefined} />;
}

export function Segmented<T extends string>({ value, options, onChange, disabled, compact = false, id = 'seg' }: {
  value: T; options: { value: T; label: string; short?: string; hint?: string }[]; onChange: (v: T) => void; disabled?: boolean; compact?: boolean; id?: string;
}) {
  return (
    <div className="inline-flex border border-steel-700 bg-steel-950">
      {options.map((o) => (
        <button key={o.value} type="button" title={o.hint} disabled={disabled} onClick={() => onChange(o.value)}
          className={cn('relative px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] transition-colors', value === o.value ? 'text-black' : 'text-steel-400 hover:text-steel-100')}>
          {value === o.value && <motion.span layoutId={id} className="absolute inset-0 bg-heat" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          <span className="relative">{compact ? o.short ?? o.label : o.label}</span>
        </button>
      ))}
    </div>
  );
}

/* LED-segment meter. */
export function Meter({ value, max = 10, segments = 20, tone = 'heat', label, showValue = true, className }: {
  value: number; max?: number; segments?: number; tone?: 'heat' | 'ice' | 'ok'; label?: string; showValue?: boolean; className?: string;
}) {
  const lit = Math.round((Math.max(0, Math.min(max, value)) / max) * segments);
  const color = tone === 'heat' ? 'bg-heat' : tone === 'ice' ? 'bg-ice' : 'bg-ok';
  return (
    <div className={cn('flex items-center gap-2', className)}>
      {label && <span className="label w-20 shrink-0 tracking-[0.14em]">{label}</span>}
      <div className="flex flex-1 gap-[2px]">
        {Array.from({ length: segments }, (_, i) => (
          <motion.span key={i} className={cn('h-2 flex-1', i < lit ? color : 'bg-steel-800')}
            initial={{ scaleY: 0.2, opacity: 0 }} animate={{ scaleY: 1, opacity: 1 }} transition={{ delay: i * 0.015, duration: 0.2 }} />
        ))}
      </div>
      {showValue && <span className="readout w-8 text-right text-[12px] text-steel-200">{Number.isInteger(value) ? value : value.toFixed(1)}</span>}
    </div>
  );
}

export function CountUp({ value, decimals = 0, suffix = '' }: { value: number; decimals?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => `${v.toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: decimals })}${suffix}`);
  useEffect(() => {
    if (!inView) return;
    const controls = animate(mv, value, { duration: 1.6, ease: [0.7, 0, 0.2, 1] });
    return () => controls.stop();
  }, [inView, value, mv]);
  return <motion.span ref={ref}>{text}</motion.span>;
}

/* Numeric readout tile that flips in on a 3D hinge. */
export function Readout({ index, label, value, decimals, suffix, delay = 0, accent = false }: {
  index: string; label: string; value: number; decimals?: number; suffix?: string; delay?: number; accent?: boolean;
}) {
  return (
    <motion.div initial={{ opacity: 0, rotateX: -70 }} animate={{ opacity: 1, rotateX: 0 }} transition={{ delay, duration: 0.8, ease: [0.7, 0, 0.2, 1] }}
      style={{ transformPerspective: 700, transformOrigin: 'top center' }} className={cn('panel ticks p-4', accent && 'ticks-heat')}>
      <div className="flex items-center justify-between"><span className="label">{label}</span><span className="readout text-[11px] text-steel-500">{index}</span></div>
      <div className={cn('readout mt-4 text-[28px] leading-none tracking-tight', accent ? 'text-heat' : 'text-steel-100')}>
        <CountUp value={value} decimals={decimals} suffix={suffix} />
      </div>
    </motion.div>
  );
}

export function Empty({ code, title, children }: { code: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <div className="readout border border-dashed border-steel-600 px-2 py-1 text-[11px] text-steel-500">{code}</div>
      <div className="font-mono text-xs uppercase tracking-[0.2em] text-steel-200">{title}</div>
      {children && <div className="max-w-sm text-xs leading-relaxed text-steel-400">{children}</div>}
    </div>
  );
}

export function TiltCard({ children, className }: { children: ReactNode; className?: string }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotateX = useTransform(y, [-0.5, 0.5], [9, -9]);
  const rotateY = useTransform(x, [-0.5, 0.5], [-11, 11]);
  return (
    <motion.div
      style={{ rotateX, rotateY, transformPerspective: 900, transformStyle: 'preserve-3d' }}
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - r.left) / r.width - 0.5);
        y.set((e.clientY - r.top) / r.height - 0.5);
      }}
      onPointerLeave={() => { x.set(0); y.set(0); }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/* Small inline glyph drawn in CSS, used instead of icon-font icons. */
export function Glyph({ kind, className }: { kind: 'plus' | 'arrow' | 'stop' | 'down' | 'refresh' | 'ext' | 'copy' | 'x'; className?: string }) {
  const paths: Record<typeof kind, string> = {
    plus: 'M8 2v12M2 8h12',
    arrow: 'M3 8h10M9 4l4 4-4 4',
    stop: 'M4 4h8v8H4z',
    down: 'M8 2v9M4 7l4 4 4-4M3 14h10',
    refresh: 'M13 8a5 5 0 1 1-1.5-3.6M13 2v3h-3',
    ext: 'M6 3H3v10h10v-3M9 3h4v4M13 3 7 9',
    copy: 'M5 5h8v8H5zM3 11V3h8',
    x: 'M3 3l10 10M13 3 3 13',
  };
  return (
    <svg viewBox="0 0 16 16" className={cn('size-3.5 shrink-0', className)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="square">
      <path d={paths[kind]} />
    </svg>
  );
}
