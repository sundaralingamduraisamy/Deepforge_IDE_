import { animate, motion, useMotionValue, useSpring, useTransform } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/utils';

/*
 * The live app inside a machined device: phone, tablet or laptop, rendered with CSS 3D
 * so the frame stays a real, clickable page. Switching device spins the stage; the
 * frame tilts towards the cursor, and orbit mode turns it slowly for a demo.
 */

export type Device = 'full' | 'laptop' | 'tablet' | 'phone';

export const DEVICE_LIST: { id: Device; label: string }[] = [
  { id: 'full', label: 'Full' },
  { id: 'laptop', label: 'Laptop' },
  { id: 'tablet', label: 'Tablet' },
  { id: 'phone', label: 'Phone' },
];

const SCREEN: Record<Exclude<Device, 'full'>, { w: number; h: number; bezel: number; radius: number }> = {
  laptop: { w: 1280, h: 800, bezel: 14, radius: 14 },
  tablet: { w: 820, h: 1180, bezel: 18, radius: 34 },
  phone: { w: 390, h: 844, bezel: 12, radius: 48 },
};

export default function DeviceStage({ device, orbit, children }: { device: Device; orbit: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const spin = useMotionValue(0);
  const rx = useSpring(useTransform(my, [-1, 1], [7, -7]), { stiffness: 120, damping: 18 });
  const ryTilt = useSpring(useTransform(mx, [-1, 1], [-10, 10]), { stiffness: 120, damping: 18 });
  const ry = useTransform(() => ryTilt.get() + spin.get());

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // A quarter turn in from the side whenever the device changes.
  useEffect(() => {
    spin.set(-70);
    const c = animate(spin, 0, { type: 'spring', stiffness: 70, damping: 14 });
    return () => c.stop();
  }, [device, spin]);

  useEffect(() => {
    if (!orbit) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = (now - t0) / 1000;
      mx.set(Math.sin(t * 0.5) * 1.6);
      my.set(Math.sin(t * 0.35) * 0.6);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); mx.set(0); my.set(0); };
  }, [orbit, mx, my]);

  const onMove = (e: React.PointerEvent) => {
    if (orbit || device === 'full') return;
    const r = e.currentTarget.getBoundingClientRect();
    mx.set(((e.clientX - r.left) / r.width) * 2 - 1);
    my.set(((e.clientY - r.top) / r.height) * 2 - 1);
  };

  if (device === 'full') {
    return <div ref={box} className="size-full border border-steel-600 bg-white">{children}</div>;
  }

  const s = SCREEN[device];
  const outerW = s.w + s.bezel * 2;
  const outerH = s.h + s.bezel * 2 + (device === 'laptop' ? 70 : 0);
  const scale = Math.min(1, (size.w - 40) / outerW, (size.h - 40) / outerH);

  return (
    <div ref={box} onPointerMove={onMove} onPointerLeave={() => { if (!orbit) { mx.set(0); my.set(0); } }}
      className="relative size-full overflow-hidden" style={{ perspective: 1800 }}>
      {/* floor reflection */}
      <div className="pointer-events-none absolute inset-x-[10%] bottom-[6%] h-24 rounded-[50%] bg-heat/10 blur-3xl" />
      <motion.div style={{ rotateX: rx, rotateY: ry, scale, transformStyle: 'preserve-3d', width: outerW, height: outerH,
        left: '50%', top: '50%', marginLeft: -outerW / 2, marginTop: -outerH / 2 }} className="absolute">
        <div
          className={cn('relative bg-[linear-gradient(145deg,#2c323a,#0c0e11_40%,#161a1f)] shadow-[0_40px_80px_-20px_rgba(0,0,0,0.9),0_0_0_1px_#4a525d,inset_0_1px_0_rgba(255,255,255,0.08)]')}
          style={{ padding: s.bezel, borderRadius: s.radius, width: outerW, height: s.h + s.bezel * 2, transform: 'translateZ(20px)' }}>
          {device === 'phone' && <div className="absolute left-1/2 top-[20px] z-10 h-[26px] w-[110px] -translate-x-1/2 rounded-full bg-black" />}
          {device === 'laptop' && <div className="absolute left-1/2 top-[5px] size-[5px] -translate-x-1/2 rounded-full bg-steel-600" />}
          <div className="relative size-full overflow-hidden bg-white" style={{ borderRadius: Math.max(4, s.radius - s.bezel) }}>
            {children}
            {/* glass glare */}
            <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(115deg,rgba(255,255,255,0.10),transparent_35%)]" />
          </div>
        </div>
        {device === 'laptop' && (
          <div className="absolute left-1/2 top-[calc(100%-70px)] -translate-x-1/2" style={{ transformStyle: 'preserve-3d', width: outerW * 1.12 }}>
            <div className="h-[18px] rounded-b-[16px] bg-[linear-gradient(180deg,#4a525d,#161a1f)] shadow-[0_30px_60px_-10px_rgba(0,0,0,0.9)]"
              style={{ transform: 'rotateX(60deg)', transformOrigin: 'top' }} />
            <div className="mx-auto h-[6px] w-[18%] rounded-b-md bg-steel-700" />
          </div>
        )}
      </motion.div>
    </div>
  );
}
