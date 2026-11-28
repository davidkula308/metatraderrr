import { describe, expect, it } from "vitest";
import { assertCentralCustomer, assertCustomerConnection } from "@/lib/crypto/access";

const now = Date.UTC(2026, 10, 28);
const connection = { scope: "broker-write", license_version: 3 };
const license = { status: "active", apps: ["broker"], expires_at: null, account_access_version: 3, device_id: "registered-device" };
const mapping = { tenant_id: "customer-a", central_license_id: "customer-a" };

describe("crypto customer authorization", () => {
  it("a service credential alone is not customer authority", () => {
    expect(() => assertCustomerConnection(null, license, mapping, ["broker-write"], now)).toThrow("customer_connection_required");
  });
  it("read-only customer connections cannot withdraw", () => {
    expect(() => assertCustomerConnection({ ...connection, scope: "broker-read" }, license, mapping, ["broker-write"], now)).toThrow("customer_connection_required");
  });
  it("suspended licenses cannot withdraw", () => {
    expect(() => assertCustomerConnection(connection, { ...license, status: "suspended" }, mapping, ["broker-write"], now)).toThrow("customer_license_invalid");
  });
  it("expired licenses cannot withdraw", () => {
    expect(() => assertCustomerConnection(connection, { ...license, expires_at: new Date(now - 1).toISOString() }, mapping, ["broker-write"], now)).toThrow("customer_license_invalid");
  });
  it("reassigned devices invalidate old connection versions", () => {
    expect(() => assertCustomerConnection(connection, { ...license, account_access_version: 4 }, mapping, ["broker-write"], now)).toThrow("customer_license_invalid");
  });
  it("missing mappings never select the shared owner account", () => {
    expect(() => assertCustomerConnection(connection, license, null, ["broker-write"], now)).toThrow("customer_mapping_required");
  });
  it("central approval without a customer identity is insufficient", () => {
    expect(() => assertCentralCustomer({ ok: true }, "customer-a")).toThrow("central_customer_identity_missing");
  });
  it("a central license for another customer is rejected", () => {
    expect(() => assertCentralCustomer({ ok: true, licenseId: "customer-b" }, "customer-a")).toThrow("customer_mismatch");
  });
  it("only matching mapped active licensed connections pass", () => {
    expect(() => assertCustomerConnection(connection, license, mapping, ["broker-write"], now)).not.toThrow();
    expect(() => assertCentralCustomer({ ok: true, licenseId: "customer-a" }, "customer-a")).not.toThrow();
  });
});