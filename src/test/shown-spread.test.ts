import { describe, expect, it } from "vitest";
import { shownAsk } from "@/lib/market/symbols";
import { accountRef } from "@/components/mt5/screens/Menu";

describe("displayed spread", () => {
  it("shows the ask further from the bid without touching the traded quote", () => {
    const q = { symbol: "AUDCAD", bid: 0.94797, ask: 0.94813 };
    expect(shownAsk(q)).toBe(0.94837);
    expect(q.ask).toBe(0.94813);
  });
});

describe("account reference", () => {
  it("is a stable 8-digit number for a login", () => {
    expect(accountRef("134683126")).toMatch(/^\d{8}$/);
    expect(accountRef("134683126")).toBe(accountRef(134683126));
    expect(accountRef("134683126")).not.toBe(accountRef("134683127"));
  });
});
