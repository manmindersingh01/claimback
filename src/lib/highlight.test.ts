import { describe, expect, it } from "vitest";
import { quoteRange, segments } from "./highlight";

const source = "Scheme period\t1st November 2026 to 30th  November 2026 (both days inclusive)\nSlab: 5 - 9 cases: 2%";

describe("quoteRange", () => {
  it("finds a quote despite different spacing and punctuation", () => {
    const r = quoteRange("1st November 2026 to 30th November 2026", source)!;
    expect(source.slice(r[0], r[1])).toBe("1st November 2026 to 30th  November 2026");
  });
  it("spans a quote shortened with ...", () => {
    const r = quoteRange("Scheme period ... both days inclusive", source)!;
    expect(source.slice(r[0], r[1])).toBe("Scheme period\t1st November 2026 to 30th  November 2026 (both days inclusive");
  });
  it("returns null for words that are not there", () => {
    expect(quoteRange("5-9 cases: 3%", source)).toBeNull();
    expect(quoteRange("", source)).toBeNull();
  });
});

describe("segments", () => {
  it("splits text into plain and marked pieces", () => {
    const s = segments("abcdef", [
      { id: "x", start: 1, end: 4 },
      { id: "y", start: 3, end: 5 },
    ]);
    expect(s).toEqual([
      { text: "a", ids: [] },
      { text: "bc", ids: ["x"] },
      { text: "d", ids: ["x", "y"] },
      { text: "e", ids: ["y"] },
      { text: "f", ids: [] },
    ]);
  });
});
