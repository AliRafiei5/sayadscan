/**
 * Helpers for a CHAIN of Gemini models: the first model is preferred, and when
 * it is out of quota (or unavailable) the next one is tried, and so on.
 * Every model has its own free-tier quota, so a chain multiplies what we can use.
 */
import type { RateLimitInfo } from "./api-types";

/**
 * Reads the model list. `GEMINI_MODELS` ("a,b,c", best first) wins; if it is
 * empty, the older pair GEMINI_MODEL + GEMINI_FALLBACK_MODEL is used.
 * Spaces and duplicates are removed, the order is kept.
 */
export function parseModelList(
  models: string | undefined,
  model: string | undefined,
  fallbackModel: string | undefined,
): string[] {
  const raw =
    models !== undefined && models.trim() !== ""
      ? models.split(",")
      : [model ?? "", fallbackModel ?? ""];

  const result: string[] = [];
  for (const item of raw) {
    const name = item.trim();
    if (name !== "" && !result.includes(name)) result.push(name);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Cooldowns: remember (for a while) which models just said "no"       */
/* ------------------------------------------------------------------ */

const DAILY_COOLDOWN_MS = 30 * 60_000; // daily quota: look again after 30 minutes
const DEFAULT_COOLDOWN_MS = 60_000; // per-minute quota without a hint
export const UNUSABLE_COOLDOWN_MS = 10 * 60_000; // model not found / no permission

// In memory, per server instance. It is only an optimization: if the memory is
// lost, the worst case is one extra (fast) rejected request.
const coolingUntil = new Map<string, number>();

/** How long to leave a model alone after a 429. */
export function cooldownMs(info: RateLimitInfo): number {
  if (info.quota === "day") return DAILY_COOLDOWN_MS;
  const wanted = (info.retryAfterSec ?? DEFAULT_COOLDOWN_MS / 1000) * 1000;
  return Math.min(Math.max(wanted, 5_000), DAILY_COOLDOWN_MS);
}

export function startCooldown(model: string, ms: number, now: number = Date.now()): void {
  coolingUntil.set(model, now + ms);
}

export function isCoolingDown(model: string, now: number = Date.now()): boolean {
  const until = coolingUntil.get(model);
  return until !== undefined && until > now;
}

/** Available models first (same order), models that are cooling down last. */
export function orderByAvailability(models: string[], now: number = Date.now()): string[] {
  return [
    ...models.filter((model) => !isCoolingDown(model, now)),
    ...models.filter((model) => isCoolingDown(model, now)),
  ];
}

export function resetCooldowns(): void {
  coolingUntil.clear();
}

/**
 * Several models said 429. Report the one that will recover first:
 * a per-minute limit beats an unknown one, which beats a daily limit;
 * a shorter wait beats a longer one.
 */
export function pickQuotaInfo(infos: RateLimitInfo[]): RateLimitInfo | undefined {
  const rank = { minute: 0, unknown: 1, day: 2 } as const;
  return [...infos].sort(
    (a, b) =>
      rank[a.quota] - rank[b.quota] ||
      (a.retryAfterSec ?? Number.POSITIVE_INFINITY) -
        (b.retryAfterSec ?? Number.POSITIVE_INFINITY),
  )[0];
}