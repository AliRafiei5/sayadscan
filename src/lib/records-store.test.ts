import { describe, expect, it } from "vitest";
import { CHEQUE_FIELD_LIST } from "./cheque-fields";
import type { ChequeConfidence, ChequeRecord, ChequeValues } from "./records";
import * as store from "./records-store";

// A minimal fake of the browser's localStorage, so the test can run in Node.
const data = new Map<string, string>();
let failWrites = false;

(globalThis as unknown as { window: unknown }).window = {
  localStorage: {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failWrites) throw new Error("quota exceeded");
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  },
  addEventListener: () => {},
  removeEventListener: () => {},
};

function makeRecord(id: string): ChequeRecord {
  const values = {} as ChequeValues;
  const confidence = {} as ChequeConfidence;
  for (const field of CHEQUE_FIELD_LIST) {
    values[field.key] = "";
    confidence[field.key] = "high";
  }
  return {
    id,
    confirmedAt: "2026-12-07T10:00:00.000Z",
    model: "test-model",
    values,
    original: { ...values },
    confidence,
    validation: { errors: 0, warnings: 0 },
    acknowledgedErrors: false,
  };
}

describe("records store", () => {
  it("starts empty", () => {
    expect(store.getSnapshot().length).toBe(0);
    expect(store.getServerSnapshot().length).toBe(0);
  });

  it("saves new records (newest first) in storage", () => {
    expect(store.addRecord(makeRecord("a"))).toBe(true);
    expect(store.addRecord(makeRecord("b"))).toBe(true);
    expect(store.getSnapshot().map((r) => r.id)).toEqual(["b", "a"]);
    expect(JSON.parse(data.get(store.STORAGE_KEY) ?? "[]").length).toBe(2);
  });

  it("tells subscribers about changes and removes records", () => {
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls++;
    });
    store.removeRecord("a");
    unsubscribe();
    expect(calls).toBe(1);
    expect(store.getSnapshot().map((r) => r.id)).toEqual(["b"]);
  });

  it("keeps the record in memory when saving fails", () => {
    failWrites = true;
    expect(store.addRecord(makeRecord("c"))).toBe(false);
    failWrites = false;
    expect(store.getSnapshot()[0].id).toBe("c");
  });

  it("clears everything", () => {
    store.clearRecords();
    expect(store.getSnapshot().length).toBe(0);
    expect(data.get(store.STORAGE_KEY)).toBe("[]");
  });
});