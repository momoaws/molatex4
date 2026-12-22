import { describe, expect, it } from "vitest";
import { berlinUsageDay } from "../services/ai-usage";

describe("built-in AI usage day", () => {
  it("uses the Berlin calendar day rather than UTC", () => {
    expect(berlinUsageDay(new Date("2026-12-21T23:30:00.000Z"))).toBe("2026-12-22");
  });
});
