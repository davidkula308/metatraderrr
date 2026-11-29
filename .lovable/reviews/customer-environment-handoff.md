# Separate customer environments across the four apps

## What is completed in MT5

The MT5 preview now requires a verified customer account for terminal screens, settings, account names, funding, history, HFT controls, broker reads/writes and crypto-transfer verification. An app-wide service key alone no longer reads or changes the owner's account. The private manager session still opens the preserved legacy owner account (`OWNER-MAIN`). Existing accounts, deposits and settled transfers have not been reassigned.

Customers use a **license key + Customer ID**. Customer IDs are visible/copyable in License management. New licenses receive an ID automatically. New customer accounts start with zero funding, not a copy of the owner's balance. Activation is atomic and device-bound; resetting devices invalidates all that customer's app connections while retaining account records.

Continuous simulations open an initial pair, then varying groups of two or three without waiting for previous positions to close. Group gaps are 0.5–1 second; individual lifetimes are 1.5–2 seconds, within the requested 0.5–2-second window. Single runs retain explicitly submitted timing/counts. Outcomes retain five wins per small loss and lot-proportional amounts. Remote Stop drains existing entries independently. Dark selections survive HFT version-counter restarts, account surfaces and canvas charts follow dark mode, and chart controls remain compact after prices load.

Verification: 136 tests passed. A live preview test activated separate customers A and B, observed up to seven overlapping positions in A, read results through A's History, confirmed B's unchanged zero balance/name/light theme, rejected unscoped service access (401), rejected withdrawal with a Binance read connection (403), retried one deposit without double credit, and rejected a second device using A's license. Dark Android/iPhone charts and compact desktop views were inspected. All verification licenses were revoked afterwards; their test-only audit records remain.

## What is not completed

This chat has read-only access to Exnessbroker, Binanceappp and Highfrequencybott. Their code and published sites have **not** been changed. Do not treat the four published apps as isolated until the prompts below are implemented and all apps are published and tested together. The current MT5 edits also need publishing.

The checked-out Exness adapter omits `X-Account-Token`; HFT still reads/writes a shared `controller_state` row keyed `default`; Binance's MT5 summary/transfer verification calls use only shared service credentials. Those calls will fail closed against the updated MT5 until paired customer tokens are forwarded.

Browsers cannot prove that unrelated websites run on the same physical phone. This implementation binds one installation per app to the same licensed customer. For a strict single-physical-device guarantee across origins, use a shared signed native installation identity; do not claim a Customer ID alone proves hardware identity.

The existing Binance central license identity remains authoritative for crypto ownership. Existing MT5 `tenant_bindings` still require owner-reviewed mappings. Do not manufacture a central UUID from a typed Customer ID, reuse a wallet address as identity, or bypass the approved-intent and destination-ownership checks. A new real customer crypto transfer remains unverified until those mappings and the other apps' ownership responses are connected.

## Shared implementation contract

MT5 licensing endpoint: `https://metatraderrr.lovable.app/api/public/licensing`.

1. Collect the customer's license key and Customer ID once. Generate/store a non-extractable P-256 signing key per installation. Reuse the same installation key after reload.
2. Create a proof with `app`, `id`, `time`, `nonce`, `signature`, `deviceId`, `publicKey`. `deviceId` is the lowercase SHA-256 hex of `publicKey.x + ':' + publicKey.y`. `time` is a 13-digit current millisecond timestamp, `nonce` a new UUID. Sign the UTF-8 string `app:id:time:nonce` with ECDSA/SHA-256; `signature` is standard base64 of the signature bytes. The public JWK uses `kty: EC`, `crv: P-256`, `x`, `y`. Use fresh single-use proofs for every request and require automatic device time.
3. Proxy `{action:'activate', key, customerId, proof}` to MT5 server-side. Activation proof uses `id: 'activate'`; the response supplies the license `id`, matching `customerId` and registered apps. Do not expose or log the key.
4. Proxy `{action:'check', proof}` with the returned license UUID before accepting customer commands. Reject any mismatching Customer ID, revoked/suspended/expired license or different registered installation. Enforce this on the server, not only in the activation screen.
5. Once activated, proxy `{action:'connect', proof}` server-side. The response supplies a scoped `accountToken`; store it only in protected, customer-owned server storage. Rotate on explicit reconnection, not on every polling cycle. Never return it to browser code or log it.
6. Every MT5 request carries the existing app service `Authorization: Bearer ...` credential **and** `X-Account-Token: <that customer's saved token>`. MT5 resolves the account from this token. Do not accept an arbitrary browser `accountId`, Customer ID or wallet as authority. Never fall back to a shared account on failure.
7. License app names/scopes: Exness uses `broker` → `broker-write`; HFT uses `remote` → `remote`; Binance uses `binance` → `crypto-read`. The license must explicitly include the app. Existing license app selections are preserved; managers can add Binance via Save apps.
8. Customer-specific database records, commands, settings, jobs and caches must all use the verified customer context. Handle signed-out, customer-switch and license-reset paths by clearing stale customer data and refusing previously saved connection tokens. Service secrets remain service-to-service credentials, never customer licenses.

Reference MT5 proof format/verification: `src/lib/licensing/client.ts`, `crypto.ts`, `licensing.server.ts`, and `accounts.server.ts`. Exact registered customer ID/central identity mapping must be owner-reviewed, not automatically inferred.

## Prompt to paste in Exnessbroker

Implement the shared contract above in this project, not just its visuals. Check out the latest MetaTrader project's licensing modules to match the exact proof format and API. Keep existing license checks and permissions; add the MT5 family Customer ID binding rather than silently replacing existing licenses.

- Inspect `src/lib/broker/simulator.server.ts`, broker server functions, deposit submission, withdrawal submission/status watchers, account naming/settings and background jobs. The current MT5 adapter sends only a shared Bearer credential: fix every caller to obtain the current customer's protected connection and forward `X-Account-Token`.
- Key all customer state by the server-verified customer environment. Never cache a single global account snapshot, use a shared customer row, or trust browser account IDs. Preserve the owner's environment and existing records; require review before assigning legacy ownership.
- Read authoritative MT5 balance/equity/positions. Submit deposits with a stable UUID requestId; reuse that ID on retry. Never mirror fetched totals by issuing new deposits. Plain `{action:'withdraw',amount:N}` retains its behavior but must be customer-scoped.
- Crypto withdrawals additionally require existing central Binance license identity, reviewed tenant mapping, immutable approved intent and destination ownership. Forward the registered broker account token. Read MT5's nested transfer reply; refresh account totals separately. Keep pending work on errors/timeouts and declare success only after Binance confirms credited. Never re-debit or replay a settled transfer.
- Bind Exness's own authenticated license session to the saved customer connection server-side. A shared password or app secret alone must never select a customer's environment. Add ownership tests for customer A/B across every read/write/job, and test deposit retries, customer-switch cache clearing and expired/revoked keys.
- Publish only after verification, then test Exness A deposit/trade close/withdrawal against MT5 A while MT5/Exness B remain unchanged. Do not claim Binance/HFT were edited here.

## Prompt to paste in Highfrequencybott

Implement the shared contract above. Keep the existing license and manager permissions; add a server-verified Customer ID/license/installation binding to the MT5 connection.

- Replace customer access to the shared `controller_state` row keyed `default` in `src/lib/sync.functions.ts` and `src/lib/mt5.server.ts` with server-resolved customer-specific rows. A shared controller password must not grant access to every customer's state. Keep owner/manager settings separate and preserve legacy data without guessing its customer.
- Protect config load/save, push target changes, reads, Start/Stop/Close All, appearance and all scheduled/retry jobs. Obtain the current customer's saved remote account token server-side; forward it on every MT5 GET/POST. Do not expose the service key or account token to browsers. No global fallback on missing/mismatched pairing.
- `https://metatraderrr.lovable.app/api/public/remote-config` is the MT5 receiver. Read the authoritative snapshot returned by MT5; never generate a second independent balance or trade engine in HFT.
- Continuous mode must not wait for all positions in a wave to close. MT5 now opens two first, replenishes varying groups of two/three while previous entries remain open, and uses 0.5–2-second timing. Display actual positions from MT5, not a fixed local wave count. Explicit single runs retain their count and requested hold/cadence.
- Send Start/Stop/Close All immediately, not through a resettable typing debounce. Send lot, continuity, profit range and an accurate `updatedAt` on settings revisions. Save `simTheme` per customer; don't reset it to `auto` on load or overwrite another customer's selection. A restarted version counter must not replay older settings over newer ones.
- Test A/B config and account separation, immediate Start acknowledgement, overlapping positions, individual Stop drainage, dark selection persistence and license invalidation. Publish and test with MT5; do not claim other apps changed here.

## Prompt to paste in Binanceappp

Implement the shared contract above while preserving Binance's central licensing and wallet ownership authority. A human-readable MT5 family Customer ID is a label, not a replacement for the central Binance license UUID. Add an owner-reviewed mapping linking the authenticated Binance customer, active central license, registered installation and MT5 family account.

- Inspect `src/lib/binancee.functions.ts` (MT5 summary) and `src/lib/binancee.server.ts` (transfer verification). Both currently send only shared service credentials. Save a protected, customer-owned MT5 `binance` connection and forward its `X-Account-Token` on every summary and verification read. Never expose other customers' MT5 balances/positions/transfers; never add debit/control permissions to Binance's read-only connection.
- Preserve central license checks. `/api/public/licenses/access` must return the verified central license UUID on successful activation/check. MT5 crypto checks expect `{ok:true,licenseId:<central UUID>}`. Wallet resolution and approved intents must return the same verified customer/tenant identity, not only a wallet ID. Do not trust caller-supplied tenant IDs.
- Scope wallets, withdrawal intents, credit receipts, transfer lookup, balance/history and every job to that verified tenant and destination owner. A shared app secret or wallet address alone is not customer authority. Missing central license/installation/customer mapping must fail closed.
- Verify transfers through `https://metatraderrr.lovable.app/api/public/crypto-transfers/<transferId>` using the existing link Bearer credential plus this customer's scoped token. Verification may return only that customer's transfer. Do not reassociate settled legacy transfers without an explicit owner-reviewed mapping.
- Keep credit exactly once, immutable intent/amount/network/address checks, durable receipts and retries. Only HTTP 200 with `status:'credited'` acknowledges completed delivery. Never replay transfers to repair waiting indicators or silently reverse settled records.
- Add A/B ownership tests for every affected screen/function/job; test foreign-wallet rejection, foreign-transfer 404, inactive license denial and receipt replay without extra credit. Publish and verify a fresh approved customer withdrawal with Exness and MT5. Do not claim HFT/Exness changed here.

## Release checklist

- Publish MT5 after applying this change.
- Apply the appropriate prompt in each of the three project chats and publish those changes.
- Give each customer their matching license key and Customer ID; register the apps once per installation.
- Review existing customer/central-license mappings and explicitly preserve `OWNER-MAIN`.
- Test customer A actions while customer B is signed in to every app, including background jobs, restart, deposits, trade history and a new approved crypto withdrawal.
- Never weaken licenses, share a global account as a compatibility fallback, or report all-four-app verification from only MT5 receiver tests.