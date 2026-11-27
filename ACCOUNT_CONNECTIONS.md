# Central customer connections

## Deployment status

MT5 changes are implemented in preview, not published. All legacy data remains in its original storage. There are currently no owner-reviewed tenant mappings, so customer financial access fails closed. Manager sign-in still accesses the preserved owner account.

**External dependency:** Binance's accessible project/source and actual `licenses/access` request/response contract were not available. The published endpoint returned `400 invalid_request` to a request containing only `app: mt5`. The adapter below is intentionally strict and must be aligned with Binance's confirmed contract before enabling customers. Do not loosen identity checks just to obtain a 200 response.

`LICENSE_MT5_RELAY_KEY` has been saved securely in MT5. Binance must have the same shared credential.

## Central access adapter (pending external contract verification)

MT5 sends from its server:

```http
POST https://binanceappp.lovable.app/api/public/licenses/access
Authorization: Bearer <LICENSE_MT5_RELAY_KEY>
Content-Type: application/json
```

```json
{"app":"mt5","licenseId":"<central UUID>","subjectId":"<central customer ID>","installationId":"<central registered installation>","deviceId":"<central registered installation>"}
```

The adapter currently requires `ok:true`, `allowed:true`, `app:"mt5"`, and matching `licenseId`, `tenantId`, `subjectId`, `installationId`; `licenseId` and `tenantId` must be the same UUID. All identity fields come from a manager-reviewed mapping and registered MT5 proof, not a browser-selected tenant. If Binance has a different signed/validated response, adapt the parser to its verified contract rather than accepting arbitrary customer claims.

## Preserve and review legacy ownership

License management → Review legacy customer ownership takes the existing MT5 account ID, Binance central license UUID, central customer ID and central installation ID. The manager must explicitly confirm ownership. The server revalidates the central license before storing a unique mapping. Existing money, positions, logs and settings remain under the original internal account ID; their tenant ownership is the reviewed mapping. Legacy transfers are tagged only when that account is reviewed. No automatic email/name matching, reassignment, deletion or global customer fallback occurs.

The local MT5 device must already be activated. It is bound separately from the central Binance installation. Device resets require renewed reviewed linking; old tokens do not inherit a new device's access.

## Authenticated connected app requests

Send all customer API calls from the connected app server, selecting the connection from that app's verified customer session:

- `Authorization: Bearer <existing service key>`
- `X-Ecosystem-Tenant: <central license UUID>`
- `X-Account-Token: <private scoped token>`
- Optional `X-Account-Id: <internal MT5 account ID>`; if sent, it must match the authorized mapping.

The tenant header is never sufficient authorization. A valid local scope token, current license/device binding and central licensing approval are also required. A fresh signed `X-App-License` proof can replace the token for an appropriately permitted app.

Broker responses include `tenantId` at top level. Crypto withdrawal, verification and receipt records include the persisted `tenantId`. Account balances, deposits and equity are authoritative; fetched totals must not be posted back as new deposits.

## One-time registration handoff

For an activated and reviewed MT5 customer, generate a private app code in Admin → Private app connections. Codes expire after five minutes, are consumed atomically once, are destination-specific and do not export any private device key.

The destination app authenticates its customer and derives their central UUID **server-side** before redemption:

```http
POST https://metatraderrr.lovable.app/api/public/account-pairing
Authorization: Bearer <destination service key>
X-Ecosystem-Tenant: <verified destination customer's central UUID>
Content-Type: application/json
```

```json
{"target":"exness|remote|binancee","code":"<private one-time code>"}
```

Binancee additionally sends `X-Binancee-Link-Key`. A mismatched destination customer is refused before issuing tokens. The response returns `tenantId`, internal `accountId` and private scoped connections to the destination server only. Store per authenticated customer, encrypted and never in browser state or global settings.

- Exness: `broker-write`, using Exness `SIMULATOR_BROKER_KEY` matching MT5 `BROKER_KEY`.
- Remote/HFB: `remote`, using `REMOTE_CONTROL_KEY`.
- Binancee: `broker-read` and `crypto-read`, using `BINANCEE_SIMULATOR_READ_KEY` plus `BINANCEE_LINK_KEY` for handoff.

This completes linked registration for an already reviewed customer; initial Binance-issued registration/activation handoff remains blocked on Binance's actual server contract/project access.

## Binance read access and transfers

GET `/api/public/broker` accepts the dedicated read Bearer key with the customer's token and tenant header; it never grants writes. Standard case-insensitive Bearer syntax is supported. Invalid service/token credentials return 401, missing/mismatched tenant authorization returns 403, and unavailable central verification returns 503. A shared read key alone intentionally cannot read a global account.

MT5 resolves USDT/TRC20 destinations at Binance before debit, sending the source `tenantId` in body and `X-Ecosystem-Tenant`. The resolver must return the same `tenantId` with its `walletId`. Missing/mismatched destination tenant yields no debit. Preserve the atomic debit and receipt outbox; retries never debit again. Verification requires `crypto-read` token plus `BINANCEE_LINK_KEY` and matching tenant header.

## Verification and remaining steps

Automated tests cover two customer accounts, central identity mismatch, read-key authorization/write refusal, independent funding/trades/settings, tenant-tagged transfers, destination mismatch and one-time handoff replay. Browser checks confirm unauthorized broker refusal and manager sign-in protection without runtime errors.

Live two-customer Binance licensing, activated end-to-end registration, external read-key agreement, destination resolution and receipt delivery remain **unverified**: no external app project was accessible, no reviewed customer identity was provided, and the central access contract is missing. Do not publish or enable sales until those checks pass. No secret values were printed, rotated or exported.
