/**
 * The queue logic for processing many cheques one after another while
 * respecting the free plan's limits. It has no React and no network code:
 * everything it needs (running one item, waiting, the clock) is passed in as
 * "hooks", so it can be tested with a fake clock.
 */
import type { RateLimitInfo } from "./api-types";

/** Where one image is in the batch. */
export type ItemStatus =
  | "preparing" // being resized in the browser
  | "queued" // waiting for its turn
  | "running" // sent to the server, waiting for the answer
  | "waiting" // the per-minute limit was hit; waiting before trying again
  | "done" // extracted, waiting for the human review
  | "failed"
  | "confirmed"; // reviewed and saved

export type Outcome =
  | { kind: "success" }
  | { kind: "failure"; message: string; rateLimit?: RateLimitInfo };

export interface QueueConfig {
  /** Minimum time between the START of two requests. */
  minIntervalMs: number;
  /** How many times one cheque may hit the per-minute limit before it fails. */
  maxAttempts: number;
  /** How long to wait when Gemini does not say how long. */
  defaultRetryMs: number;
  /** Waits longer than this are treated like a daily limit. */
  maxWaitMs: number;
}

/**
 * The free plan allowed 15 requests per minute for flash-lite on our account,
 * which is one request every 4 seconds. We keep a safety margin: 5 seconds.
 */
export const DEFAULT_QUEUE_CONFIG: QueueConfig = {
  minIntervalMs: 5_000,
  maxAttempts: 3,
  defaultRetryMs: 60_000,
  maxWaitMs: 120_000,
};

export type QueueEvent =
  | { type: "start"; id: string; attempt: number }
  | { type: "done"; id: string }
  | { type: "failed"; id: string; message: string }
  | { type: "rate-limited"; id: string; waitMs: number }
  | { type: "daily-limit"; id: string; message: string };

export interface QueueHooks {
  /** Processes one cheque (the real app calls the server here). */
  run(id: string): Promise<Outcome>;
  onEvent(event: QueueEvent): void;
  /** Waits; "pace" = spacing between requests, "rate-limit" = Gemini said wait. */
  wait(ms: number, reason: "pace" | "rate-limit"): Promise<void>;
  now(): number;
  isCancelled(): boolean;
}

export type QueueResult = "finished" | "cancelled" | "daily-limit";

/** How long to wait after a per-minute limit (a little more than Gemini asked). */
export function waitAfterRateLimit(
  retryAfterSec: number | undefined,
  config: QueueConfig = DEFAULT_QUEUE_CONFIG,
): number {
  const wanted =
    retryAfterSec !== undefined ? retryAfterSec * 1000 + 1_000 : config.defaultRetryMs;
  return Math.min(Math.max(wanted, 5_000), config.maxWaitMs);
}

/**
 * Goes through `ids` in order, one at a time:
 * - keeps at least `minIntervalMs` between request starts,
 * - on a per-minute limit: waits and retries the SAME cheque (up to maxAttempts),
 * - on a daily limit (or a very long wait): stops; the rest stay queued,
 * - on any other error: marks that cheque as failed and moves on.
 */
export async function processQueue(
  ids: string[],
  hooks: QueueHooks,
  config: QueueConfig = DEFAULT_QUEUE_CONFIG,
): Promise<QueueResult> {
  let lastStart = Number.NEGATIVE_INFINITY;

  for (const id of ids) {
    let attempt = 0;

    while (true) {
      if (hooks.isCancelled()) return "cancelled";

      const paceMs = lastStart + config.minIntervalMs - hooks.now();
      if (paceMs > 0) {
        await hooks.wait(paceMs, "pace");
        if (hooks.isCancelled()) return "cancelled";
      }

      attempt++;
      lastStart = hooks.now();
      hooks.onEvent({ type: "start", id, attempt });
      const outcome = await hooks.run(id);

      if (outcome.kind === "success") {
        hooks.onEvent({ type: "done", id });
        break;
      }

      const limit = outcome.rateLimit;
      if (!limit) {
        hooks.onEvent({ type: "failed", id, message: outcome.message });
        break;
      }

      const tooLong =
        limit.retryAfterSec !== undefined &&
        limit.retryAfterSec * 1000 > config.maxWaitMs;
      if (limit.quota === "day" || tooLong) {
        hooks.onEvent({ type: "daily-limit", id, message: outcome.message });
        return "daily-limit";
      }

      if (attempt >= config.maxAttempts) {
        hooks.onEvent({ type: "failed", id, message: outcome.message });
        break;
      }

      const waitMs = waitAfterRateLimit(limit.retryAfterSec, config);
      hooks.onEvent({ type: "rate-limited", id, waitMs });
      await hooks.wait(waitMs, "rate-limit");
    }
  }

  return hooks.isCancelled() ? "cancelled" : "finished";
}