import fs from "fs";
import path from "path";

export interface IntakeStep {
  id: string;
  prompt: string;
  fields: string[];
}

export interface IntakeConfig {
  id: string;
  title: string;
  handoffMessage: string;
  completeMessage: string;
  steps: IntakeStep[];
}

export interface IntakeState {
  conversationKey: string;
  active: boolean;
  stepIndex: number;
  answers: Record<string, string>;
  startedAt: string;
  completedAt?: string;
}

const configPath = path.join(process.cwd(), "data", "jlc", "will_intake.json");
const storePath = path.join(process.cwd(), "data", "jlc", "intake_sessions.json");

let configCache: IntakeConfig | null = null;

function loadConfig(): IntakeConfig {
  if (configCache) return configCache;
  configCache = JSON.parse(fs.readFileSync(configPath, "utf-8")) as IntakeConfig;
  return configCache;
}

function loadStore(): Record<string, IntakeState> {
  try {
    return JSON.parse(fs.readFileSync(storePath, "utf-8")) as Record<string, IntakeState>;
  } catch {
    return {};
  }
}

function saveStore(store: Record<string, IntakeState>): void {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  fs.writeFileSync(storePath, JSON.stringify(store, null, 2) + "\n", "utf-8");
}

function keyFor(conversationId?: string): string {
  return conversationId && conversationId.trim() ? conversationId.trim() : "";
}

/** Create a stable session id when the client has no conversationId yet. */
export function ensureConversationKey(conversationId?: string): string {
  const existing = keyFor(conversationId);
  if (existing) return existing;
  return `intake-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function getIntake(conversationId?: string): IntakeState | null {
  const key = keyFor(conversationId);
  if (!key) return null;
  const store = loadStore();
  return store[key] ?? null;
}

export function isIntakeActive(conversationId?: string): boolean {
  const s = getIntake(conversationId);
  return Boolean(s?.active);
}

export function startIntake(conversationId?: string): IntakeState {
  const store = loadStore();
  const key = ensureConversationKey(conversationId);
  const state: IntakeState = {
    conversationKey: key,
    active: true,
    stepIndex: 0,
    answers: {},
    startedAt: new Date().toISOString(),
  };
  store[key] = state;
  saveStore(store);
  return state;
}

export function clearIntake(conversationId?: string): void {
  const store = loadStore();
  const key = keyFor(conversationId);
  if (store[key]) {
    store[key].active = false;
    store[key].completedAt = new Date().toISOString();
    saveStore(store);
  }
}

function formatSummary(state: IntakeState): string {
  const cfg = loadConfig();
  const lines = [`Intake summary (${cfg.title}):`];
  for (const step of cfg.steps) {
    const val = state.answers[step.id];
    if (val) lines.push(`- ${step.id}: ${val}`);
  }
  return lines.join("\n");
}

/**
 * Advance will-intake questionnaire. First call after startIntake should pass
 * the user's original complex question (stored under step 0 answer as context)
 * or we treat first handle as answering step 0.
 */
export function handleIntakeTurn(
  conversationId: string | undefined,
  userMessage: string
): { answer: string; done: boolean; state: IntakeState; conversationId: string } {
  const cfg = loadConfig();
  const store = loadStore();
  let key = keyFor(conversationId);
  let state = key ? store[key] : undefined;
  if (!state?.active) {
    state = startIntake(conversationId);
    key = state.conversationKey;
  }

  // If we just started (no answers yet), greet + ask first question without consuming message as answer
  // unless answers already exist from prior turns.
  const answering = Object.keys(state.answers).length > 0 || state.stepIndex > 0;

  if (!answering && state.stepIndex === 0 && !state.answers._seed) {
    // Seed with original matter description, then ask first form question
    state.answers._seed = userMessage;
    store[key] = state;
    saveStore(store);
    const first = cfg.steps[0];
    return {
      answer: `${cfg.handoffMessage}\n\n${first.prompt}`,
      done: false,
      state,
      conversationId: key,
    };
  }

  // Store answer for current step
  const step = cfg.steps[state.stepIndex];
  if (step) {
    state.answers[step.id] = userMessage.trim();
    state.stepIndex += 1;
  }

  if (state.stepIndex >= cfg.steps.length) {
    state.active = false;
    state.completedAt = new Date().toISOString();
    store[key] = state;
    saveStore(store);
    return {
      answer: `${cfg.completeMessage}\n\n${formatSummary(state)}`,
      done: true,
      state,
      conversationId: key,
    };
  }

  store[key] = state;
  saveStore(store);
  const next = cfg.steps[state.stepIndex];
  return {
    answer: next.prompt,
    done: false,
    state,
    conversationId: key,
  };
}

export function intakeHandoffOpener(
  conversationId: string | undefined,
  userMessage: string
): { answer: string; conversationId: string } {
  const turn = handleIntakeTurn(conversationId, userMessage);
  return { answer: turn.answer, conversationId: turn.conversationId };
}
