// Lightweight offline-first submission queue using AsyncStorage.
// Used by Staff task completion so kitchen Wi-Fi drops don't lose work.
import AsyncStorage from "@react-native-async-storage/async-storage";

const QUEUE_KEY = "qsr_pending_submissions_v1";
const API_BASE = `${process.env.EXPO_PUBLIC_BACKEND_URL}/api`;

export type PendingSubmission = {
  id: string;                        // local uuid for dedupe
  path: string;                      // "/staff/tasks/complete"
  payload: Record<string, any>;
  token: string;
  created_at: number;
  task_title?: string;
};

async function readQueue(): Promise<PendingSubmission[]> {
  const raw = await AsyncStorage.getItem(QUEUE_KEY);
  if (!raw) return [];
  try { return JSON.parse(raw) as PendingSubmission[]; }
  catch { return []; }
}

async function writeQueue(arr: PendingSubmission[]) {
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(arr));
}

export async function queueSize(): Promise<number> {
  return (await readQueue()).length;
}

export async function listPending(): Promise<PendingSubmission[]> {
  return readQueue();
}

export async function enqueue(item: Omit<PendingSubmission, "id" | "created_at">) {
  const q = await readQueue();
  const full: PendingSubmission = {
    ...item,
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    created_at: Date.now(),
  };
  q.push(full);
  await writeQueue(q);
  return full;
}

export async function drain(): Promise<{ pushed: number; remaining: number; errors: string[] }> {
  const q = await readQueue();
  if (q.length === 0) return { pushed: 0, remaining: 0, errors: [] };
  const survivors: PendingSubmission[] = [];
  const errors: string[] = [];
  let pushed = 0;
  for (const item of q) {
    try {
      const r = await fetch(`${API_BASE}${item.path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${item.token}`,
        },
        body: JSON.stringify(item.payload),
      });
      if (r.ok) {
        pushed += 1;
      } else if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) {
        // Hard client error (e.g. validation, auth, conflict) — drop so we don't loop forever
        errors.push(`${item.task_title || item.path}: HTTP ${r.status}`);
      } else {
        // Server / network / transient — keep
        survivors.push(item);
      }
    } catch (e: any) {
      // Network failure — keep
      survivors.push(item);
      errors.push(e?.message || "network error");
    }
  }
  await writeQueue(survivors);
  return { pushed, remaining: survivors.length, errors };
}

export async function clearQueue() {
  await AsyncStorage.removeItem(QUEUE_KEY);
}

// ----- Optimistic completion tracking (Module 2.1: instant tick on offline) -----
const OPT_KEY = "qsr_optimistic_completed_v1";

type OptimisticEntry = { task_id: string; date: string; completed_at: number };

async function readOpt(): Promise<OptimisticEntry[]> {
  const raw = await AsyncStorage.getItem(OPT_KEY);
  if (!raw) return [];
  try { return JSON.parse(raw) as OptimisticEntry[]; } catch { return []; }
}

async function writeOpt(arr: OptimisticEntry[]) {
  await AsyncStorage.setItem(OPT_KEY, JSON.stringify(arr));
}

export async function markOptimisticComplete(task_id: string, date: string) {
  const arr = await readOpt();
  if (!arr.find((e) => e.task_id === task_id && e.date === date)) {
    arr.push({ task_id, date, completed_at: Date.now() });
    await writeOpt(arr);
  }
}

export async function getOptimisticCompletedIds(date: string): Promise<string[]> {
  // Prune entries older than 2 days
  const cutoff = Date.now() - 1000 * 60 * 60 * 48;
  const arr = (await readOpt()).filter((e) => e.completed_at >= cutoff);
  await writeOpt(arr);
  return arr.filter((e) => e.date === date).map((e) => e.task_id);
}

export async function clearOptimisticForTask(task_id: string) {
  const arr = await readOpt();
  await writeOpt(arr.filter((e) => e.task_id !== task_id));
}
