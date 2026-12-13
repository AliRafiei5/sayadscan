import { describe, expect, it } from "vitest";
import {
  cooldownMs,
  isCoolingDown,
  orderByAvailability,
  parseModelList,
  pickQuotaInfo,
  resetCooldowns,
  startCooldown,
} from "./model-chain";

describe("parseModelList", () => {
  it("reads GEMINI_MODELS, trims spaces and removes duplicates", () => {
    expect(parseModelList(" a , b,a,, c ", "x", "y")).toEqual(["a", "b", "c"]);
  });

  it("falls back to the old two variables", () => {
    expect(parseModelList(undefined, "main", "backup")).toEqual(["main", "backup"]);
    expect(parseModelList("   ", "main", undefined)).toEqual(["main"]);
    expect(parseModelList("", "same", "same")).toEqual(["same"]);
  });

  it("returns an empty list when nothing is set", () => {
    expect(parseModelList(undefined, undefined, undefined)).toEqual([]);
  });
});

describe("cooldowns", () => {
  it("puts cooling models last without changing the order of the rest", () => {
    resetCooldowns();
    startCooldown("hydrogen", 60_000, 1_000);
    expect(isCoolingDown("hydrogen", 2_000)).toBe(true);
    expect(isCoolingDown("hydrogen", 70_000)).toBe(false); // expired
    expect(orderByAvailability(["hydrogen", "flash", "lite"], 2_000)).toEqual(["flash", "lite", "hydrogen"]);
    expect(orderByAvailability(["hydrogen", "flash", "lite"], 70_000)).toEqual(["hydrogen", "flash", "lite"]);
    resetCooldowns();
  });

  it("chooses cooldown lengths from the kind of limit", () => {
    expect(cooldownMs({ quota: "day" })).toBe(30 * 60_000);
    expect(cooldownMs({ quota: "minute", retryAfterSec: 20 })).toBe(20_000);
    expect(cooldownMs({ quota: "minute" })).toBe(60_000);
    expect(cooldownMs({ quota: "unknown", retryAfterSec: 1 })).toBe(5_000);
    expect(cooldownMs({ quota: "minute", retryAfterSec: 99_999 })).toBe(30 * 60_000);
  });
});

describe("pickQuotaInfo", () => {
  it("prefers the limit that recovers first", () => {
    expect(
      pickQuotaInfo([
        { quota: "day" },
        { quota: "minute", retryAfterSec: 40 },
        { quota: "minute", retryAfterSec: 12 },
      ]),
    ).toEqual({ quota: "minute", retryAfterSec: 12 });
    expect(pickQuotaInfo([{ quota: "day" }, { quota: "unknown" }])).toEqual({ quota: "unknown" });
    expect(pickQuotaInfo([])).toBeUndefined();
  });
});