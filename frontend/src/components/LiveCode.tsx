import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../lib/utils';
import { useStudio } from '../store/studio';

/*
 * Code as the model writes it. The stream arrives in bursts; a typewriter eases the
 * visible text towards it so it reads character by character, the way it is produced.
 */

const KEYWORDS = /\b(import|from|export|default|const|let|var|function|return|if|else|for|while|switch|case|break|new|class|extends|interface|type|async|await|try|catch|throw|of|in|as|null|undefined|true|false|this)\b/;
const TOKEN = /(\/\/.*$|\/\*.*?\*\/|<file path="[^"]*">|<\/file>|"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`(?:[^`\\]|\\.)*`?|\b\d+(?:\.\d+)?\b|<\/?[A-Za-z][\w.]*|\b[A-Za-z_$][\w$]*\b)/g;

function Line({ text }: { text: string }) {
  const parts: { t: string; c: string }[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ t: text.slice(last, i), c: '' });
    const tok = m[0];
    let c = '';
    if (tok.startsWith('<file') || tok === '</file>') c = 'text-heat font-semibold';
    else if (tok.startsWith('//') || tok.startsWith('/*')) c = 'text-steel-500 italic';
    else if (/^["'`]/.test(tok)) c = 'text-ok';
    else if (/^\d/.test(tok)) c = 'text-warn';
    else if (tok.startsWith('<')) c = 'text-ice';
    else if (KEYWORDS.test(tok) && tok.match(KEYWORDS)?.[0] === tok) c = 'text-heat-soft';
    else if (/^[A-Z]/.test(tok)) c = 'text-steel-100';
    parts.push({ t: tok, c });
    last = i + tok.length;
  }
  if (last < text.length) parts.push({ t: text.slice(last), c: '' });
  return <>{parts.map((p, i) => <span key={i} className={p.c}>{p.t}</span>)}</>;
}

export default function LiveCode() {
  const streaming = useStudio((s) => s.streaming);
  const lastStream = useStudio((s) => s.lastStream);
  const files = useStudio((s) => s.files);
  const active = useStudio((s) => s.activeFile);
  const stream = streaming ?? lastStream;
  const live = !!streaming;

  // Absolute character positions: the tail covers [end - tail.length, end).
  const target = useMemo(() => {
    if (stream?.tail) return { text: stream.tail, end: stream.chars, start: Math.max(0, stream.chars - stream.tail.length), label: stream.role };
    const content = active ? files[active] ?? '' : '';
    return { text: content, end: content.length, start: 0, label: active ?? 'idle' };
  }, [stream, files, active]);

  const [pos, setPos] = useState(target.end);
  const posRef = useRef(pos);
  const key = `${target.label}`;
  const lastKey = useRef(key);

  useEffect(() => {
    if (lastKey.current !== key) {
      lastKey.current = key;
      posRef.current = target.start;
    }
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - prev) / 1000);
      prev = now;
      let p = Math.max(posRef.current, target.start);
      const gap = target.end - p;
      if (gap <= 0) { posRef.current = target.end; setPos(target.end); return; }
      p += Math.max(1, Math.ceil(gap * dt * (live ? 2.5 : 6)), Math.ceil(dt * 90));
      posRef.current = Math.min(p, target.end);
      setPos(posRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, key, live]);

  const shown = target.text.slice(0, Math.max(0, pos - target.start));
  const lines = shown.split('\n');
  const visible = lines.slice(-120);
  const firstNo = lines.length - visible.length + 1;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [shown.length]);
  const file = [...shown.matchAll(/<file path="([^"]+)">/g)].pop()?.[1];

  return (
    <div className="flex h-full flex-col bg-steel-950">
      <div className="flex items-center gap-3 border-b border-steel-700 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em]">
        <span className={cn('size-1.5', live ? 'animate-pulse bg-heat' : 'bg-steel-600')} />
        <span className={live ? 'text-heat' : 'text-steel-400'}>{live ? `${stream?.role} streaming` : stream ? `last ${stream.role} output` : 'source'}</span>
        <span className="truncate normal-case tracking-normal text-steel-300">{file ?? (stream ? '' : active)}</span>
        <span className="readout ml-auto text-steel-500">{pos.toLocaleString()} ch</span>
      </div>
      <div ref={box} className="scanlines min-h-0 flex-1 overflow-y-auto py-2 font-mono text-[12.5px] leading-[1.6]">
        {visible.map((l, i) => (
          <div key={firstNo + i} className="flex whitespace-pre">
            <span className="w-12 shrink-0 select-none pr-3 text-right text-steel-500">{firstNo + i}</span>
            <span className="min-w-0 text-steel-300"><Line text={l} />{i === visible.length - 1 && <span className={cn('ml-px inline-block h-[1.05em] w-[7px] translate-y-[2px] bg-heat', !live && 'animate-blink')} />}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
