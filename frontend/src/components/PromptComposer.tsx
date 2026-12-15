import { useState, type KeyboardEvent } from 'react';
import { cn } from '../lib/utils';
import { useStudio } from '../store/studio';
import StrategyPicker from './StrategyPicker';
import { Glyph } from './ui';

export default function PromptComposer({ compact = false, placeholder }: { compact?: boolean; placeholder?: string }) {
  const [text, setText] = useState('');
  const running = useStudio((s) => s.running);
  const run = useStudio((s) => s.run);
  const cancel = useStudio((s) => s.cancel);

  const submit = () => {
    if (!text.trim() || running) return;
    run(text);
    setText('');
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <div className={cn('group border bg-steel-950/95 transition-colors focus-within:border-heat', compact ? 'border-steel-700' : 'ticks ticks-heat relative border-steel-600')}>
      <div className="flex items-start gap-3 px-3 pt-3">
        <span className="readout select-none pt-[3px] text-sm text-heat">&gt;</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          rows={compact ? 2 : 3}
          placeholder={placeholder ?? 'describe the system to build'}
          className={cn('w-full resize-none bg-transparent font-mono text-steel-100 caret-heat placeholder:text-steel-500 focus:outline-none', compact ? 'text-[13px]' : 'text-[15px] leading-relaxed')}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-steel-800 px-3 py-2">
        <StrategyPicker compact={compact} id={compact ? 'strategy-compact' : 'strategy-hero'} />
        <div className="flex items-center gap-3">
          {!compact && <span className="label hidden sm:inline">enter to run / shift+enter newline</span>}
          {running ? (
            <button onClick={cancel} className="flex items-center gap-2 border border-fail/50 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-fail hover:bg-fail/10">
              <Glyph kind="stop" className="size-3" /> Abort
            </button>
          ) : (
            <button onClick={submit} disabled={!text.trim()}
              className="flex items-center gap-2 bg-heat px-3.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-black transition-colors hover:bg-heat-soft disabled:bg-steel-700 disabled:text-steel-500">
              Forge <Glyph kind="arrow" className="size-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
