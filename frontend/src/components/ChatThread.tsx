import { motion } from 'motion/react';
import { useEffect, useRef } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '../lib/utils';
import { useStudio } from '../store/studio';

function stamp(at?: number) {
  const d = at ? new Date(at < 1e12 ? at * 1000 : at) : null;
  return d ? d.toLocaleTimeString([], { hour12: false }) : '--:--:--';
}

export default function ChatThread() {
  const messages = useStudio((s) => s.messages);
  const running = useStudio((s) => s.running);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, running]);

  return (
    <div className="space-y-4">
      {messages.map((m, i) => (
        <motion.div key={`${i}-${m.at ?? ''}`} initial={{ opacity: 0, x: m.role === 'user' ? 12 : -12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3 }}>
          <div className="mb-1 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em]">
            <span className={m.role === 'user' ? 'text-heat' : 'text-steel-300'}>{m.role === 'user' ? 'Operator' : 'Forge'}</span>
            <span className="h-px flex-1 bg-steel-800" />
            <span className="readout text-steel-500">{stamp(m.at)}</span>
          </div>
          <div className={cn('markdown border-l pl-3 text-[13px] leading-relaxed', m.role === 'user' ? 'border-heat text-steel-100' : 'border-steel-600 text-steel-300')}>
            <Markdown remarkPlugins={[remarkGfm]}>{m.content}</Markdown>
          </div>
        </motion.div>
      ))}
      {running && (
        <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.18em] text-steel-400">
          <span className="text-heat">Forge</span> agents working<span className="inline-block h-3 w-1.5 animate-blink bg-heat" />
        </div>
      )}
      <div ref={end} />
    </div>
  );
}
