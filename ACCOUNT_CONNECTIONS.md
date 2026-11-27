# Account-specific app connections

Publish MT5 before switching connected apps to this contract. MT5 is still the financial source of truth, but each centrally registered license now owns a separate account. New licensed accounts start with zero funding; the existing owner’s state, positions and history are preserved.

## Customer requests

The account ID is the `accountId` returned by a successful central license activation or check at `POST https://metatraderrr.lovable.app/api/public/licensing`. It is the central license UUID, not the displayed account login. An ID alone is not authentication.

To exchange a scoped connection token, each Exness/Binancee/Remote server proxy sends `POST /api/public/account-connection` with body `{ "scope": "broker-write" }` (or `broker-read`, `remote`, `crypto-read`) and these headers:

- `Authorization: Bearer <the existing service credential>` — keep this on the server, never in browser code.
- `X-Account-Id: <accountId from central activation/check>`.
- `X-App-License: <JSON fresh signed proof from that license’s registered installation identity>`.

The response returns `accountId`, `scope` and `token` once to the server proxy. Store the token securely on that connected app’s server, never show it or put it in browser code. Subsequent requests send the existing service Bearer key, `X-Account-Id` and `X-Account-Token: <stored token>`; no phone needs to remain open. A write token can also read that same broker account, but a read token cannot write. Requesting a new token for the same account/scope replaces the old one. Device resets, expiry, suspension, revocation and license permission changes invalidate tokens. Re-link using a fresh device proof afterward.

Alternatively, forward a fresh `X-App-License` proof on each request instead of a token.

The proof uses the existing central licensing format: app, license id, deviceId, publicKey, time, unique nonce and signature. Use a new signed proof for every request and retry: proofs expire after 60 seconds and nonces are single-use. Use the same central registered installation identity across app proxies, not independently generated browser keys on each origin. A customer's proof cannot select another license’s account or the owner. Remote requests require the licensed remote app. Suspended/revoked/expired/unbound licenses are refused.

- Exness GET/POST `/api/public/broker`: Exness `SIMULATOR_BROKER_KEY` still matches MT5 `BROKER_KEY`.
- Binancee GET `/api/public/broker`: `BINANCEE_SIMULATOR_READ_KEY` remains read-only; it cannot deposit, trade or withdraw.
- Remote GET/POST `/api/public/remote-config`: keep `REMOTE_CONTROL_KEY`.
- Binancee GET `/api/public/crypto-transfers/{transferId}`: keep `BINANCEE_LINK_KEY`; verification is restricted to the authorized account.

Outbox crypto receipts include `accountId`. Binancee must select the stored `crypto-read` connection for that account when verifying a receipt; never use one customer’s token for another.

Both broker and remote responses include `accountId`. Read funding/balance/equity from that account's returned fields. Never resend fetched totals as fresh deposits. Deposit request IDs remain idempotent within each account; crypto IDs are globally unique and a collision with a different account is rejected without returning that account’s receipt.

## Existing owner

The reserved owner account ID is `00000000-0000-4000-8000-000000000001` (public identifier, not a secret). License-manager sign-in accesses this preserved account. Existing dedicated service credentials may select only this owner ID without a device proof; they cannot select customer accounts unless accompanied by a matching licensed device proof. Missing account headers are rejected instead of defaulting to the owner. Do not distribute these service credentials to customers.

## All-device sign-out

The requested reset clears all device license bindings and invalidates manager sessions; it does not delete licenses, owner funds or customer account data. Devices must enter their existing license key to activate again. The manager must sign in again. Cached financial data is cleared on denied access, and the app checks access before displaying the account.

No connected-project code was modified here. Update each connected app's server proxy to exchange scoped tokens and forward the headers above before enabling customer account integration.
