import { create } from 'zustand';
import { toast } from 'sonner';
import { api, wsUrl } from '../lib/api';
import type {
  BuildEvent, ChatMessage, LlmCall, Plan, Project, Role, Selection, ServerEvent, StageId, StageStatus, Strategy,
} from '../lib/types';

export const PIPELINE: { id: StageId; label: string; hint: string }[] = [
  { id: 'scout', label: 'Scout', hint: 'Discover & benchmark models' },
  { id: 'classify', label: 'Classify', hint: 'Understand the request' },
  { id: 'plan', label: 'Architect', hint: 'Design files & features' },
  { id: 'generate', label: 'Generate', hint: 'Write the code' },
  { id: 'build', label: 'Build', hint: 'tsc + vite build' },
  { id: 'fix', label: 'Fix', hint: 'Repair build errors' },
  { id: 'preview', label: 'Preview', hint: 'Live app' },
];

export interface StageState {
  status: StageStatus;
  message: string;
  startedAt?: number;
  endedAt?: number;
}

export interface LogLine {
  at: number;
  kind: 'info' | 'ok' | 'warn' | 'error' | 'llm';
  text: string;
}

type ConnState = 'connecting' | 'open' | 'closed';

export type WorkbenchTab = 'live' | 'preview' | 'code' | 'structure' | 'build' | 'plan';

export interface Streaming {
  role: Role;
  chars: number;
  /** The latest stretch of text the model has streamed. */
  tail: string;
  at: number;
}

interface StudioState {
  conn: ConnState;
  running: boolean;
  strategy: Strategy;
  projectId: string | null;
  project: Project | null;
  stages: Record<StageId, StageState>;
  selection: Selection | null;
  plan: Plan | null;
  files: Record<string, string>;
  changed: string[];
  activeFile: string | null;
  builds: BuildEvent[];
  calls: LlmCall[];
  streaming: Streaming | null;
  /** The last finished stream, kept so the live view can stay on it after a run. */
  lastStream: Streaming | null;
  wbTab: WorkbenchTab;
  paletteOpen: boolean;
  previewUrl: string;
  previewNonce: number;
  messages: ChatMessage[];
  logs: LogLine[];
  startedAt: number | null;
  finishedAt: number | null;

  connect: () => void;
  run: (prompt: string) => void;
  cancel: () => void;
  setStrategy: (s: Strategy) => void;
  setActiveFile: (path: string) => void;
  newProject: () => void;
  openProject: (id: string) => Promise<void>;
  refreshPreview: () => void;
  setWbTab: (tab: WorkbenchTab) => void;
  setPalette: (open: boolean) => void;
}

const emptyStages = (): Record<StageId, StageState> =>
  Object.fromEntries(
    [...PIPELINE.map((p) => p.id), 'chat'].map((id) => [id, { status: 'idle', message: '' }]),
  ) as Record<StageId, StageState>;

let socket: WebSocket | null = null;
let reconnectTimer: number | undefined;
let retry = 0;

function pickActiveFile(files: Record<string, string>, current: string | null): string | null {
  if (current && files[current] !== undefined) return current;
  if (files['src/App.tsx'] !== undefined) return 'src/App.tsx';
  return Object.keys(files).sort()[0] ?? null;
}

export const useStudio = create<StudioState>((set, get) => {
  const log = (kind: LogLine['kind'], text: string) =>
    set((s) => ({ logs: [...s.logs.slice(-400), { at: Date.now(), kind, text }] }));

  const handle = (e: ServerEvent) => {
    switch (e.type) {
      case 'started':
        set({ projectId: e.project_id });
        log('info', `run started for project ${e.project_id.slice(0, 8)}`);
        break;
      case 'stage': {
        const now = Date.now();
        set((s) => {
          const prev = s.stages[e.stage] ?? { status: 'idle', message: '' };
          return {
            stages: {
              ...s.stages,
              [e.stage]: {
                status: e.status,
                message: e.message,
                startedAt: e.status === 'running' ? now : prev.startedAt,
                endedAt: e.status === 'running' ? undefined : now,
              },
            },
            streaming: e.status === 'running' ? s.streaming : null,
            lastStream: e.status === 'running' ? s.lastStream : (s.streaming ?? s.lastStream),
          };
        });
        log(e.status === 'error' ? 'error' : e.status === 'done' ? 'ok' : 'info', e.message);
        break;
      }
      case 'selection':
        set({ selection: e.selection });
        break;
      case 'llm':
        set((s) => ({ calls: [...s.calls, e] }));
        log('llm', `${e.role} → ${e.provider}/${e.model} · ${e.latency.toFixed(1)}s · ${e.input_tokens + e.output_tokens} tok${e.fallback_used ? ' · fallback' : ''}`);
        break;
      case 'progress':
        set((s) => ({
          streaming: { role: e.role, chars: e.chars, tail: e.tail ?? s.streaming?.tail ?? '', at: Date.now() },
          wbTab: !s.streaming && (e.role === 'coder' || e.role === 'fixer') && s.wbTab !== 'structure' ? 'live' : s.wbTab,
        }));
        break;
      case 'plan':
        set({ plan: e.plan });
        break;
      case 'files':
        set((s) => ({ files: e.files, changed: e.changed, activeFile: pickActiveFile(e.files, s.activeFile) }));
        break;
      case 'repair':
        e.notes.forEach((n) => log('warn', `auto-repair: ${n}`));
        break;
      case 'build':
        set((s) => ({ builds: [...s.builds, e] }));
        e.checks.forEach((c) =>
          log(c.ok ? 'ok' : 'error', `${c.ok ? 'PASS' : 'FAIL'} ${c.stage}${c.skipped ? ' (skipped)' : ''} ${c.duration ? `· ${c.duration}s` : ''}${c.ok ? '' : `\n${c.errors}`}`),
        );
        break;
      case 'preview':
        set((s) => ({ previewUrl: e.url, previewNonce: s.previewNonce + 1 }));
        break;
      case 'chat':
        set((s) => ({ messages: [...s.messages, { role: 'assistant', content: e.content, at: Date.now() / 1000 }] }));
        break;
      case 'complete':
        set({ running: false, project: e.project, finishedAt: Date.now(), streaming: null });
        if (e.project.build_ok) toast.success(`${e.project.title ?? e.project.name} is ready`);
        break;
      case 'error':
        set((s) => ({
          running: false,
          streaming: null,
          finishedAt: Date.now(),
          messages: [...s.messages, { role: 'assistant', content: `Run failed: ${e.message}` }],
        }));
        log('error', e.message);
        toast.error(e.message.split('\n')[0]);
        break;
      case 'pong':
        break;
    }
  };

  return {
    conn: 'closed',
    running: false,
    strategy: (localStorage.getItem('deepforge.strategy') as Strategy | null) ?? 'balanced',
    projectId: null,
    project: null,
    stages: emptyStages(),
    selection: null,
    plan: null,
    files: {},
    changed: [],
    activeFile: null,
    builds: [],
    calls: [],
    streaming: null,
    lastStream: null,
    wbTab: 'preview',
    paletteOpen: false,
    previewUrl: '',
    previewNonce: 0,
    messages: [],
    logs: [],
    startedAt: null,
    finishedAt: null,

    connect: () => {
      if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
      set({ conn: 'connecting' });
      const ws = new WebSocket(wsUrl());
      socket = ws;
      ws.onopen = () => {
        retry = 0;
        set({ conn: 'open' });
      };
      ws.onmessage = (msg) => {
        try {
          handle(JSON.parse(msg.data as string) as ServerEvent);
        } catch (err) {
          console.error('Bad event', err);
        }
      };
      ws.onclose = () => {
        if (socket !== ws) return;
        socket = null;
        const wasRunning = get().running;
        set({ conn: 'closed', running: false });
        if (wasRunning) log('error', 'Connection lost during a run.');
        window.clearTimeout(reconnectTimer);
        retry = Math.min(retry + 1, 6);
        reconnectTimer = window.setTimeout(() => get().connect(), 500 * 2 ** retry);
      };
    },

    run: (prompt) => {
      const text = prompt.trim();
      if (!text || get().running) return;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        toast.error('Not connected to the backend yet. Start it with `python run.py` in /backend.');
        get().connect();
        return;
      }
      const keepProject = Object.keys(get().files).length > 0;
      set((s) => ({
        running: true,
        stages: emptyStages(),
        builds: [],
        calls: [],
        changed: [],
        plan: keepProject ? s.plan : null,
        selection: null,
        streaming: null,
        startedAt: Date.now(),
        finishedAt: null,
        messages: [...s.messages, { role: 'user', content: text, at: Date.now() / 1000 }],
      }));
      socket.send(JSON.stringify({ type: 'run', prompt: text, strategy: get().strategy, project_id: get().projectId }));
    },

    cancel: () => socket?.send(JSON.stringify({ type: 'cancel' })),

    setStrategy: (strategy) => {
      localStorage.setItem('deepforge.strategy', strategy);
      set({ strategy });
    },

    setActiveFile: (path) => set({ activeFile: path }),

    newProject: () =>
      set({
        projectId: null, project: null, stages: emptyStages(), selection: null, plan: null, files: {}, changed: [],
        activeFile: null, builds: [], calls: [], previewUrl: '', messages: [], logs: [], startedAt: null,
        finishedAt: null,
      }),

    openProject: async (id) => {
      const p = await api.project(id);
      const files = p.files ?? {};
      set({
        projectId: p.id,
        project: p,
        files,
        activeFile: pickActiveFile(files, null),
        selection: (p.selection as Selection) ?? null,
        messages: p.history ?? [],
        stages: emptyStages(),
        builds: [],
        calls: [],
        changed: [],
        plan: null,
        logs: [],
        previewUrl: p.build_ok ? `/preview/${p.id}/` : '',
        previewNonce: get().previewNonce + 1,
      });
    },

    refreshPreview: () => set((s) => ({ previewNonce: s.previewNonce + 1 })),
    setWbTab: (wbTab) => set({ wbTab }),
    setPalette: (paletteOpen) => set({ paletteOpen }),
  };
});
