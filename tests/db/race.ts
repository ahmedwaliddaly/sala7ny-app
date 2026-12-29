// What the races of batch 5B share. Each person is a connection of their own to a real Postgres server.
import { vi } from 'vitest';
import { errorKey } from '../../src/lib/errors';

export const ROUNDS = Number(process.env.ROUNDS ?? 50);
/** What the person was told. */
export const told = (p: Promise<unknown>) => p.then(() => 'done', (e) => e.message as string);
export const ours = (message: string) => { const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}); try { return message === 'done' || errorKey(message) !== 'err.unknown'; } finally { warn.mockRestore(); } };
export const done = (all: string[]) => all.filter((m) => m === 'done').length;
export interface Race {
  title: string;
  /** What protects it, for the log, and the SQL that takes it away. */
  without: [string, string];
  prepare?: () => Promise<unknown>;
  /** Started together. The order changes every round. */
  calls: () => (() => Promise<unknown>)[];
  /** Null: the result is right. Otherwise what went wrong. */
  wrong: (told: string[]) => Promise<string | null> | string | null;
}
/** How often each wrong result happened. An answer that is not one of our messages, such as a deadlock, is wrong too. */
export async function run(race: Race, clear: () => Promise<unknown>) {
  const wrong: Record<string, number> = {};
  for (let i = 0; i < ROUNDS; i++) {
    await clear(); await race.prepare?.();
    const calls = race.calls(), turn = i % calls.length, answers: string[] = Array(calls.length);
    await Promise.all([...calls.keys()].map((_, k) => (k + turn) % calls.length).map((k) => told(calls[k]()).then((m) => { answers[k] = m; })));
    const raw = answers.find((m) => !ours(m)), what = raw ? `raw error: ${raw.slice(0, 70)}` : await race.wrong(answers);
    if (what) wrong[what] = (wrong[what] ?? 0) + 1;
  }
  return wrong;
}
export const total = (w: Record<string, number>) => Object.values(w).reduce((s, n) => s + n, 0);
