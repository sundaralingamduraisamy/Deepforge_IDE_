import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const PROVIDER_COLORS: Record<string, string> = {
  groq: '#f97316',
  openai: '#10b981',
  anthropic: '#d97757',
  google: '#60a5fa',
  openrouter: '#a78bfa',
  ollama: '#e2e8f0',
};

export const PROVIDER_LABELS: Record<string, string> = {
  groq: 'Groq',
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  google: 'Gemini',
  openrouter: 'OpenRouter',
  ollama: 'Ollama',
};

export function shortModel(model: string): string {
  return model.replace(/^(openai|meta-llama|qwen|moonshotai|deepseek|google|mistralai)\//, '');
}

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function timeAgo(epochSeconds: number): string {
  const diff = Date.now() / 1000 - epochSeconds;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function languageFor(path: string): string {
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const map: Record<string, string> = {
    tsx: 'typescript', ts: 'typescript', jsx: 'javascript', js: 'javascript', py: 'python', json: 'json',
    css: 'css', html: 'html', md: 'markdown', txt: 'plaintext', yml: 'yaml', yaml: 'yaml', sql: 'sql',
  };
  return map[ext] ?? 'plaintext';
}
