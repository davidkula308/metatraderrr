import { afterEach, describe, expect, it, vi } from "vitest";
import { binanceeClient, dbTransferStore } from "@/lib/crypto/transfers.server";
import { cryptoAccountFor } from "@/lib/crypto/access.server";
import { withdrawCrypto } from '@/lib/crypto/transfers';
import type { CryptoAccount } from '@/lib/crypto/access';

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/licensing/identity.server', () => ({ proofForIdentity: vi.fn(async () => ({ proof: 'made-up-signed-account-proof', expiresAt: 300_000 })), requireCurrentIdentity: vi.fn(async (value: unknown) => value) }));
const account: CryptoAccount = { accountId: '11111111-1111-4111-8111-111111111111', environmentId: '11111111-1111-4111-8111-111111111111', sourceAccount: '5001', connectionHash: 'a'.repeat(64), licenseVersion: 3, scope: 'broker-write', app: 'exness' };
const input = { requestId: "withdrawal_newtest", amount: 26.55, address: "TTestWalletAddress" };
function setup() {
  vi.stubEnv("BINANCEE_URL", "https://binanceappp.lovable.app");
  vi.stubEnv("BINANCEE_LINK_KEY", "test-only-credential");
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("server-side crypto integration", () => {
  it("the unscoped delivery store cannot debit any account", async () => {
    await expect(dbTransferStore.debit({ transferId: "test_request", amount: 1, address: "TTest", walletId: "w", createdAt: new Date().toISOString() })).rejects.toThrow("customer_connection_required");
  });
  it("broker crypto requests without customer credentials fail before database access", async () => {
    await expect(cryptoAccountFor(new Request("https://example.test/api/public/broker"))).rejects.toThrow("customer_connection_required");
  });
  it("an approved immutable Binance intent authorizes the exact source and amount", async () => {
    setup();
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: true, requestId: input.requestId, status: "approved", environmentId: account.environmentId }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await binanceeClient(account).authorize(input)).toEqual({ ok: true });
    const call = fetchMock.mock.calls[0];
    if (!call) throw new Error("Expected approval request");
    expect(call[0]).toBe("https://binanceappp.lovable.app/api/public/binancee/withdrawal-intent");
    const options = call[1] as RequestInit;
    expect(new Headers(options.headers).get('X-MT5-Identity-Proof')).toBe('made-up-signed-account-proof');
    expect(new Headers(options.headers).has('X-Account-Token')).toBe(false);
    expect(JSON.parse(String(options.body))).toEqual({ requestId: input.requestId, sourceApp: "exness", sourceAccount: "5001", address: input.address, asset: "USDT", network: "TRC20", amount: 26.55 });
  });
  it("awaiting intent does not authorize a debit", async () => {
    setup(); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true, requestId: input.requestId, status: "awaiting", environmentId: account.environmentId })));
    expect(await binanceeClient(account).authorize(input)).toMatchObject({ ok: false, status: 409, error: "withdrawal_awaiting_approval" });
  });
  it("changed approved parameters are a conflict, not a retryable debit", async () => {
    setup(); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false }, { status: 409 })));
    expect(await binanceeClient(account).authorize(input)).toMatchObject({ ok: false, status: 409, error: "approved_parameters_conflict" });
  });
  it("destination ownership must be present even for a valid wallet UUID", async () => {
    setup(); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true, walletId: "7f9c2b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f" })));
    await expect(binanceeClient(account).resolve(input.address)).rejects.toThrow("destination_customer_identity_missing");
  });
  it("another customer's wallet cannot receive the withdrawal", async () => {
    setup(); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true, walletId: "7f9c2b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f", environmentId: '22222222-2222-4222-8222-222222222222' })));
    await expect(binanceeClient(account).resolve(input.address)).rejects.toThrow("destination_customer_mismatch");
  });
  it("an invalid Binance service key is distinct from an unknown wallet", async () => {
    setup(); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: false }, { status: 401 })));
    await expect(binanceeClient(account).resolve(input.address)).rejects.toMatchObject({ status: 401, message: "binancee_link_unauthorized" });
  });
  it("only the resolved same-customer UUID is used for receipt delivery", async () => {
    setup(); vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true, walletId: "7f9c2b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f", environmentId: account.environmentId })));
    expect(await binanceeClient(account).resolve(input.address)).toEqual({ kind: "ok", walletId: "7f9c2b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f" });
  });
  it('a Binance administrator-review response never debits or resolves a wallet', async () => {
    setup(); const fetchMock = vi.fn().mockResolvedValue(Response.json({ ok: false, error: 'administrator_review_required' }, { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const debit = vi.fn();
    const store = { find: async () => null, debit, updateDelivery: vi.fn(), duePending: async () => [] };
    const reply = await withdrawCrypto({ ...input, destination: { type: 'crypto', asset: 'USDT', network: 'TRC20', address: input.address } }, store, binanceeClient(account), Date.now());
    expect(reply.status).toBe(409);
    expect(reply.body['error']).toBe('withdrawal_awaiting_approval');
    expect(debit).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it('an approved intent belonging to B never authorizes A', async () => {
    setup(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ ok: true, requestId: input.requestId, status: 'approved', environmentId: '22222222-2222-4222-8222-222222222222' })));
    expect(await binanceeClient(account).authorize(input)).toMatchObject({ ok: false, status: 403, error: 'destination_customer_mismatch' });
  });
});