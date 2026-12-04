import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { RunEvent } from "@aa/shared";

type Listener = (event: RunEvent) => void;

export class EventBus {
  private listeners = new Map<string, Set<Listener>>();
  private history = new Map<string, RunEvent[]>();
  private logPath: (runId: string) => string;

  constructor(runsDir: string) {
    this.logPath = (runId) => path.join(runsDir, `${runId}.jsonl`);
  }

  create(runId: string): void {
    this.listeners.set(runId, new Set());
    this.history.set(runId, []);
    const file = this.logPath(runId);
    if (existsSync(path.dirname(file))) mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "", "utf8");
  }

  emit(runId: string, type: RunEvent["type"], message: string, data?: unknown): void {
    const event: RunEvent = { type, message, timestamp: new Date().toISOString(), data };
    this.history.get(runId)?.push(event);
    appendFileSync(this.logPath(runId), `${JSON.stringify(event)}\n`, "utf8");
    for (const listener of this.listeners.get(runId) ?? []) listener(event);
  }

  subscribe(runId: string, listener: Listener): () => void {
    const set = this.listeners.get(runId) ?? new Set<Listener>();
    set.add(listener);
    this.listeners.set(runId, set);
    for (const event of this.history.get(runId) ?? []) listener(event);
    return () => set.delete(listener);
  }
}
