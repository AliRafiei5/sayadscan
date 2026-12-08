/**
 * A tiny store that keeps the confirmed cheques in the browser's localStorage.
 * It follows the interface React's useSyncExternalStore expects:
 * subscribe / getSnapshot / getServerSnapshot.
 *
 * Only text data is stored. Cheque images are never saved.
 */
import type { ChequeRecord } from "./records";

export const STORAGE_KEY = "sayadscan:records:v1";

// Always the same object, so React sees "no change" while nothing changed.
const EMPTY: ChequeRecord[] = [];

let cache: ChequeRecord[] | null = null;
const listeners = new Set<() => void>();

function isObject(value: unknown): boolean {
  return typeof value === "object" && value !== null;
}

/** Light shape check, so damaged data in storage can never crash the page. */
function isRecord(value: unknown): value is ChequeRecord {
  if (!isObject(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.confirmedAt === "string" &&
    typeof record.model === "string" &&
    isObject(record.values) &&
    isObject(record.original) &&
    isObject(record.confidence) &&
    isObject(record.validation)
  );
}

function readFromStorage(): ChequeRecord[] {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isRecord) : EMPTY;
  } catch {
    return EMPTY; // storage blocked or data is not valid JSON
  }
}

function emit() {
  listeners.forEach((listener) => listener());
}

// Another tab changed the data: reload it and tell React.
function onStorage(event: StorageEvent) {
  if (event.key !== null && event.key !== STORAGE_KEY) return;
  cache = readFromStorage();
  emit();
}

export function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) window.addEventListener("storage", onStorage);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", onStorage);
  };
}

/** Current records (browser). */
export function getSnapshot(): ChequeRecord[] {
  if (cache === null) cache = readFromStorage();
  return cache;
}

/** Records while the page is rendered on the server: nothing is known yet. */
export function getServerSnapshot(): ChequeRecord[] {
  return EMPTY;
}

/** Updates the in-memory list and tries to save it. Returns false if saving failed. */
function save(next: ChequeRecord[]): boolean {
  cache = next;
  let persisted = true;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    persisted = false; // full storage, private mode, blocked by the browser...
    console.error("Could not save the records:", error);
  }
  emit();
  return persisted;
}

export function addRecord(record: ChequeRecord): boolean {
  return save([record, ...getSnapshot()]);
}

export function removeRecord(id: string): boolean {
  return save(getSnapshot().filter((record) => record.id !== id));
}

export function clearRecords(): boolean {
  return save([]);
}