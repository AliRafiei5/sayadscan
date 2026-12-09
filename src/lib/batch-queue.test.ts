import { describe, expect, it } from "vitest";
import {
  DEFAULT_QUEUE_CONFIG,
  processQueue,
  waitAfterRateLimit,
  type Outcome,
  type QueueEvent,
  type QueueHooks,
} from "./batch-queue";

/** Runs the queue on a fake clock: `wait` just moves time forward. */
async function simulate(
  ids: string[],
  outcomes: Record<string, Outcome[]>,
  options: { cancelAfterStarts?: number; runMs?: number } = {},
) {
  let clock = 0;
  const events: string[] = [];
  const starts: number[] = [];
  const waits: string[] = [];
  const queues: Record<string, Outcome[]> = Object.fromEntries(
    Object.entries(outcomes).map(([id, list]) => [id, [...list]]),
  );
  let cancelled = false;

  const hooks: QueueHooks = {
    now: () => clock,
    isCancelled: () => cancelled,
    wait: async (ms, reason) => {
      waits.push(`${reason}:${ms}`);
      clock += ms;
    },
    run: async (id) => {
      starts.push(clock);
      clock += options.runMs ?? 3_000; // a request takes a few seconds
      if (options.cancelAfterStarts !== undefined && starts.length >= options.cancelAfterStarts) {
        cancelled = true;
      }
      return queues[id]?.shift() ?? { kind: "success" };
    },
    onEvent: (event: QueueEvent) => {
      events.push(`${event.type}:${event.id}`);
    },
  };

  const result = await processQueue(ids, hooks);
  return { result, events, starts, waits };
}

const OK: Outcome = { kind: "success" };
const minuteLimit = (retryAfterSec?: number): Outcome => ({
  kind: "failure",
  message: "per-minute limit",
  rateLimit: { quota: "minute", retryAfterSec },
});

describe("processQueue", () => {
  it("processes everything and keeps 5 s between request starts", async () => {
    const { result, starts, events } = await simulate(["a", "b", "c"], {}, { runMs: 1_000 });
    expect(result).toBe("finished");
    expect(events.filter((e) => e.startsWith("done")).length).toBe(3);
    expect(starts).toEqual([0, 5_000, 10_000]);
  });

  it("does not add waiting when a request already took longer than the interval", async () => {
    const { waits } = await simulate(["a", "b"], {}, { runMs: 8_000 });
    expect(waits.length).toBe(0);
  });

  it("waits and retries the same cheque after a per-minute limit", async () => {
    const { result, events, waits } = await simulate(["a", "b"], { a: [minuteLimit(20), OK] });
    expect(result).toBe("finished");
    expect(waits).toContain("rate-limit:21000"); // 20 s + 1 s margin
    expect(events).toEqual([
      "start:a", "rate-limited:a", "start:a", "done:a", "start:b", "done:b",
    ]);
  });

  it("gives up on a cheque after 3 per-minute limits and goes on", async () => {
    const { result, events } = await simulate(["a", "b"], {
      a: [minuteLimit(1), minuteLimit(1), minuteLimit(1)],
    });
    expect(result).toBe("finished");
    expect(events).toContain("failed:a");
    expect(events).toContain("done:b");
  });

  it("stops on a daily limit and leaves the rest untouched", async () => {
    const daily: Outcome = {
      kind: "failure",
      message: "daily limit",
      rateLimit: { quota: "day" },
    };
    const { result, events } = await simulate(["a", "b", "c"], { b: [daily] });
    expect(result).toBe("daily-limit");
    expect(events).toEqual(["start:a", "done:a", "start:b", "daily-limit:b"]);
  });

  it("treats a very long wait like a daily limit", async () => {
    const { result } = await simulate(["a"], { a: [minuteLimit(3_600)] });
    expect(result).toBe("daily-limit");
  });

  it("marks other errors as failed without retrying", async () => {
    const { events } = await simulate(["a", "b"], {
      a: [{ kind: "failure", message: "bad image" }],
    });
    expect(events).toEqual(["start:a", "failed:a", "start:b", "done:b"]);
  });

  it("stops when cancelled", async () => {
    const { result, events } = await simulate(["a", "b", "c"], {}, { cancelAfterStarts: 1 });
    expect(result).toBe("cancelled");
    expect(events).not.toContain("start:b");
  });
});

describe("waitAfterRateLimit", () => {
  it("adds a margin and respects the limits", () => {
    expect(waitAfterRateLimit(30)).toBe(31_000);
    expect(waitAfterRateLimit(1)).toBe(5_000); // never shorter than 5 s
    expect(waitAfterRateLimit(undefined)).toBe(DEFAULT_QUEUE_CONFIG.defaultRetryMs);
    expect(waitAfterRateLimit(500)).toBe(DEFAULT_QUEUE_CONFIG.maxWaitMs);
  });
});