import { describe, expect, it } from "vitest";
import { assertTenantOwned, assertTenantTicket } from "@/lib/ownership.server";

const alice = { tenantId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", appId: "mt5" as const, licenseId: "license-a", installationId: "device-a" };

describe("MT5 tenant ownership", () => {
  it("allows only the owning tenant to access terminal resources", () => {
    expect(assertTenantOwned(alice, alice.tenantId)).toBe(true);
  });
  it("rejects forged tenant resources and tickets", () => {
    expect(() => assertTenantOwned(alice, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb")).toThrow("Cross-tenant resource access denied");
    expect(() => assertTenantTicket(alice, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", "123")).toThrow("Cross-tenant resource access denied");
  });
});
