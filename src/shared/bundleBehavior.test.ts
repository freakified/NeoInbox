import { describe, expect, it } from "vitest";
import {
  DEFAULT_BUNDLE_BEHAVIOR,
  getBundleBehavior,
  lastScheduledRelease,
  nextAnyScheduledRelease,
  nextScheduledRelease,
  normalizeBundleBehaviorMap,
  previousScheduledRelease,
} from "./bundleBehavior";

// Local-time helper so tests don't depend on the runner's timezone.
const local = (year: number, month: number, day: number, hour = 0, min = 0): number =>
  new Date(year, month - 1, day, hour, min, 0, 0).getTime();

describe("bundleBehavior schedule math", () => {
  it("daily: before 7 AM uses yesterday 7 AM as last release and today 7 AM as next", () => {
    const now = local(2026, 8, 5, 6, 30); // Wed 6:30 AM
    expect(lastScheduledRelease("daily", now)).toBe(local(2026, 8, 4, 7, 0));
    expect(nextScheduledRelease("daily", now)).toBe(local(2026, 8, 5, 7, 0));
  });

  it("daily: at or after 7 AM uses today 7 AM as last release and tomorrow 7 AM as next", () => {
    const now = local(2026, 8, 5, 7, 0); // Wed 7:00 AM
    expect(lastScheduledRelease("daily", now)).toBe(local(2026, 8, 5, 7, 0));
    expect(nextScheduledRelease("daily", now)).toBe(local(2026, 8, 6, 7, 0));
    expect(previousScheduledRelease("daily", local(2026, 8, 5, 7, 0))).toBe(local(2026, 8, 4, 7, 0));
  });

  it("weekly: Wednesday uses this Monday 7 AM as last release and next Monday 7 AM as next", () => {
    const wed = local(2026, 8, 5, 12, 0); // Wed Aug 5, 2026
    expect(lastScheduledRelease("weekly", wed)).toBe(local(2026, 8, 3, 7, 0)); // Mon Aug 3
    expect(nextScheduledRelease("weekly", wed)).toBe(local(2026, 8, 10, 7, 0)); // Mon Aug 10
    expect(previousScheduledRelease("weekly", local(2026, 8, 3, 7, 0))).toBe(local(2026, 7, 27, 7, 0));
  });

  it("weekly: Monday before 7 AM uses previous Monday 7 AM as last release and today 7 AM as next", () => {
    const monEarly = local(2026, 8, 3, 6, 45); // Mon Aug 3 6:45 AM
    expect(lastScheduledRelease("weekly", monEarly)).toBe(local(2026, 7, 27, 7, 0));
    expect(nextScheduledRelease("weekly", monEarly)).toBe(local(2026, 8, 3, 7, 0));
  });

  it("arrive returns Infinity for last release and null for next", () => {
    const now = local(2026, 8, 5, 12, 0);
    expect(lastScheduledRelease("arrive", now)).toBe(Infinity);
    expect(nextScheduledRelease("arrive", now)).toBeNull();
  });

  it("nextAnyScheduledRelease picks the earliest upcoming scheduled bundle", () => {
    const wed = local(2026, 8, 5, 12, 0);
    expect(
      nextAnyScheduledRelease(
        {
          promos: { bundleInInbox: true, schedule: "weekly", skipInbox: false },
          social: { bundleInInbox: true, schedule: "daily", skipInbox: false },
          forums: { bundleInInbox: false, schedule: "daily", skipInbox: true },
        },
        wed,
      ),
    ).toBe(local(2026, 8, 6, 7, 0));
  });
});

describe("bundleBehavior normalization", () => {
  it("drops default entries and personal, and fills missing fields safely", () => {
    const map = normalizeBundleBehaviorMap({
      promos: { bundleInInbox: true, schedule: "arrive", skipInbox: false },
      personal: { bundleInInbox: false, schedule: "daily", skipInbox: true },
      updates: { bundleInInbox: false, skipInbox: true },
      forums: { schedule: "weekly" },
    });
    expect(map).toEqual({
      updates: { bundleInInbox: false, schedule: "arrive", skipInbox: true },
      forums: { bundleInInbox: true, schedule: "weekly", skipInbox: false },
    });
    expect(getBundleBehavior(map, "promos")).toEqual(DEFAULT_BUNDLE_BEHAVIOR);
    expect(getBundleBehavior(map, "updates").skipInbox).toBe(true);
  });
});
