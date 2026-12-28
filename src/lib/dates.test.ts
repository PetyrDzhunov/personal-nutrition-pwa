import { describe, expect, it } from "vitest";
import { formatLongDate } from "./dates";

describe("formatLongDate", () => {
  it("formats a Bulgarian long date with a capital first letter", () => {
    expect(formatLongDate(new Date(2026, 11, 28, 12))).toBe("Понеделник, 28 декември");
  });
});
