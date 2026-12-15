import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import StrategyPicker from '../components/StrategyPicker';
import { Button, Dot, Glyph, PageHead, Panel, PanelHeader, Tag } from '../components/ui';
import { api, getAccessToken, setAccessToken, type ProviderKey, type ProviderTest } from '../lib/api';
import { PROVIDER_COLORS } from '../lib/utils';
import { useStudio } from '../store/studio';

const INFO: Record<string, { hint: string; url: string; placeholder: string }> = {
  groq: { hint: 'Free tier. Fast open-weight models such as GPT-OSS and Qwen.', url: 'https://console.groq.com/keys', placeholder: 'gsk_...' },
  openai: { hint: 'GPT models.', url: 'https://platform.openai.com/api-keys', placeholder: 'sk-...' },
  anthropic: { hint: 'Claude models, strong at code.', url: 'https://console.anthropic.com/settings/keys', placeholder: 'sk-ant-...' },
  google: { hint: 'Gemini models, free tier available.', url: 'https://aistudio.google.com/apikey', placeholder: 'AIza...' },
  openrouter: { hint: 'Hundreds of open-weight models, many free.', url: 'https://openrouter.ai/keys', placeholder: 'sk-or-...' },
  ollama: { hint: 'Local open-weight models on this PC. Enter the server URL.', url: 'https://ollama.com/download', placeholder: 'http://localhost:11434' },
};

function ProviderRow({ p, index, onSaved }: { p: ProviderKey; index: number; onSaved: () => void }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ProviderTest | null>(null);
  const info = INFO[p.provider];

  const save = async (clear = false) => {
    setBusy(true);
    try {
      const r = await api.saveKey(p.provider, clear ? '' : value);
      setResult(r);
      setValue('');
      if (clear) toast.success(`${p.label} key removed`);
      else if (r.reachable) toast.success(`${p.label}: ${r.model_count} models available`);
      else toast.error(`${p.label}: ${r.error || 'not reachable'}`);
      onSaved();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    setBusy(true);
    try { setResult(await api.testProvider(p.provider)); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="border-b border-steel-800 px-4 py-4 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <span className="readout text-[11px] text-steel-500">{String(index + 1).padStart(2, '0')}</span>
          <span className="inline-flex items-center gap-2 font-mono text-[13px] uppercase tracking-[0.16em] text-steel-100"><Dot color={PROVIDER_COLORS[p.provider]} />{p.label}</span>
          {p.source !== 'none' && <Tag tone={p.source === 'ui' ? 'heat' : 'steel'}>{p.source === 'ui' ? 'saved' : p.source === 'default' ? 'default' : '.env'} / {p.masked}</Tag>}
          {result && (result.reachable ? <Tag tone="ok">{result.model_count} models</Tag> : <Tag tone="fail">{result.error || 'unreachable'}</Tag>)}
        </div>
        <a href={info.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-steel-500 hover:text-heat">Get key <Glyph kind="ext" className="size-3" /></a>
      </div>
      <p className="mt-1.5 pl-8 text-xs text-steel-500">{info.hint}</p>
      <div className="mt-3 flex flex-wrap gap-2 pl-8">
        <input type={p.provider === 'ollama' ? 'text' : 'password'} value={value} onChange={(e) => setValue(e.target.value)} placeholder={info.placeholder} autoComplete="off" className="field min-w-0 flex-1" />
        <Button onClick={() => save()} loading={busy} disabled={!value.trim()}>Save + test</Button>
        {p.source !== 'none' && <Button variant="outline" onClick={test} disabled={busy}>Test</Button>}
        {p.source === 'ui' && <Button variant="danger" onClick={() => save(true)} disabled={busy}>Remove</Button>}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const [providers, setProviders] = useState<ProviderKey[]>([]);
  const [token, setToken] = useState(getAccessToken());
  const connect = useStudio((s) => s.connect);

  const load = () => api.providers().then(setProviders).catch((e: Error) => toast.error(e.message));
  useEffect(() => { void load(); }, []);

  return (
    <div className="h-full overflow-y-auto p-6 lg:p-8">
      <PageHead index="05" title="Settings">Keys stay on this computer (backend/.data/secrets.json) and are never sent back to the browser.</PageHead>
      <div className="grid gap-4 xl:grid-cols-[1fr_380px]">
        <Panel>
          <PanelHeader index="K" title="Model providers" meta="the scout uses every provider you add" />
          {providers.map((p, i) => (
            <motion.div key={p.provider} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
              <ProviderRow p={p} index={i} onSaved={load} />
            </motion.div>
          ))}
        </Panel>
        <div className="space-y-4">
          <Panel>
            <PanelHeader index="S" title="Default strategy" />
            <div className="p-4">
              <StrategyPicker id="strategy-settings" />
              <p className="mt-3 text-xs leading-relaxed text-steel-500">How the Model Scout trades quality, speed and cost when it ranks models for each agent.</p>
            </div>
          </Panel>
          <Panel>
            <PanelHeader index="T" title="Access token" meta="only if ACCESS_TOKEN is set" />
            <div className="flex gap-2 p-4">
              <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="optional" className="field min-w-0 flex-1" />
              <Button variant="outline" onClick={() => { setAccessToken(token.trim()); toast.success('Saved, reconnecting'); connect(); void load(); }}>Save</Button>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}
