export type Strategy = 'balanced' | 'quality' | 'speed' | 'free';
export type Role = 'classifier' | 'architect' | 'coder' | 'fixer' | 'chat';
export type StageId = 'scout' | 'classify' | 'plan' | 'generate' | 'build' | 'fix' | 'preview' | 'chat';
export type StageStatus = 'idle' | 'running' | 'done' | 'error' | 'skipped';

export interface Profile {
  family: string;
  coding: number;
  reasoning: number;
  speed: number;
  context_k: number;
  cost: number;
  open_source: boolean;
}

export interface Candidate {
  provider: string;
  model: string;
  profile: Profile;
  free: boolean;
  score: number;
  latency: number | null;
  verified: boolean | null;
}

export interface RoleChoice {
  role: Role;
  label: string;
  primary: Candidate | null;
  fallbacks: Candidate[];
  reason: string;
}

export interface ProviderInfo {
  provider: string;
  label: string;
  configured: boolean;
  reachable: boolean;
  error: string;
  model_count: number;
}

export interface Selection {
  strategy: Strategy;
  complexity: 'simple' | 'medium' | 'complex';
  roles: Record<Role, RoleChoice>;
  providers: ProviderInfo[];
  candidates_considered: number;
  created_at: number;
}

export interface BuildCheck {
  stage: string;
  ok: boolean;
  skipped: boolean;
  duration: number;
  errors: string;
  log: string;
}

export interface BuildEvent {
  attempt: number;
  ok: boolean;
  checks: BuildCheck[];
  duration: number;
}

export interface LlmCall {
  role: Role;
  provider: string;
  model: string;
  latency: number;
  input_tokens: number;
  output_tokens: number;
  fallback_used: boolean;
}

export interface Plan {
  title?: string;
  description?: string;
  style?: string;
  features?: string[];
  files?: { path: string; purpose?: string }[];
  api?: { method: string; path: string; purpose?: string }[];
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  at?: number;
}

export interface Project {
  id: string;
  name: string;
  title: string | null;
  prompt: string;
  intent: string | null;
  status: 'running' | 'ready' | 'failed';
  created_at: number;
  updated_at: number;
  build_ok: boolean | null;
  fix_attempts: number;
  file_count: number;
  selection: Partial<Selection>;
  files?: Record<string, string>;
  history?: ChatMessage[];
}

export type ServerEvent =
  | { type: 'started'; project_id: string; prompt: string }
  | { type: 'stage'; stage: StageId; status: StageStatus; message: string; attempt?: number; intent?: string }
  | { type: 'selection'; selection: Selection }
  | ({ type: 'llm' } & LlmCall)
  | { type: 'progress'; role: Role; chars: number; tail?: string }
  | { type: 'plan'; plan: Plan }
  | { type: 'files'; files: Record<string, string>; changed: string[] }
  | ({ type: 'build' } & BuildEvent)
  | { type: 'preview'; url: string }
  | { type: 'chat'; content: string }
  | { type: 'complete'; project: Project; preview_url: string }
  | { type: 'error'; message: string; project_id?: string }
  | { type: 'repair'; notes: string[] }
  | { type: 'pong' };

export interface CatalogModel {
  provider: string;
  model: string;
  free: boolean;
  profile: Profile;
  scores: Record<Role, number>;
  verified: boolean | null;
  latency: number | null;
}

export interface MetricsSummary {
  totals: { calls: number; ok: number; input_tokens: number; output_tokens: number; avg_latency: number; fallbacks: number };
  by_model: { provider: string; model: string; calls: number; ok: number; tokens: number; avg_latency: number }[];
  by_role: { role: string; calls: number; avg_latency: number; tokens: number }[];
  projects: { total: number; built_ok: number; built_failed: number; avg_fix_attempts: number; first_try_ok: number };
  recent: (LlmCall & { success: number; created_at: number })[];
}
