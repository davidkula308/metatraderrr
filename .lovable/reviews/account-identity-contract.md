# Shared MT5 customer identity: final contract

Base address: `https://metatraderrr.lovable.app`

## Issue identity

`GET /api/public/account-identity`

Server-to-server headers:
- Exness: existing broker service Bearer credential matching MT5 `BROKER_KEY`.
- Binance: existing read service Bearer credential matching MT5 `BINANCEE_SIMULATOR_READ_KEY`.
- Both: `X-Account-Token` containing the customer's existing registered connection token.

No family license, Customer ID, or supplied account ID is accepted as identity.

HTTP 200:
```json
{
  "ok": true,
  "identity": {
    "environmentId": "<account UUID returned by existing pairing>",
    "sourceAccount": "<MT5 account login>",
    "scope": "<existing connection scope>"
  },
  "proof": "<short-lived signed proof>",
  "expiresAt": 0
}
```
`expiresAt` is a real millisecond epoch timestamp five minutes after issuance; zero above illustrates the numeric type only. Cache privately only until expiry. Never log proofs or connection tokens. Responses use `Cache-Control: no-store`.

Missing or unknown account tokens return HTTP 401 `customer_connection_required`. Invalid service credentials return HTTP 401 `unauthorized`. Existing scope/version/license/device restrictions still apply, without an owner/global fallback.

## Verify identity

`POST /api/public/account-identity/verify`

Bearer credential: existing Binance link credential matching MT5 `BINANCEE_LINK_KEY`.
Body: `{ "proof": "<issued proof>" }`

HTTP 200: `{ "ok": true, "identity": { "environmentId": "<paired account UUID>", "sourceAccount": "<MT5 login>", "scope": "<scope>", "app": "exness or binance" } }`.

The signature binds the environment, login, scope, issuing service app, connection fingerprint, license version and five-minute lifetime; it never embeds the account token. Verification re-reads the connection, active/unexpired license, registered device and current login. Rotation, revocation, suspension, version changes, login changes, tampering and expiry invalidate the proof.

Wrong verifier credential returns HTTP 401. Invalid proofs return HTTP 403 `{ "ok": false, "error": "invalid_proof" }`.

## Crypto withdrawal and receipt

Keep the existing `POST /api/public/broker` request fields, broker Bearer credential and `X-Account-Token` unchanged.

For **new** crypto withdrawals, MT5 replaces the separate reviewed mapping lookup with its verified account environment. Existing legacy mapping rows and settled transfers are untouched.

MT5 sends `X-MT5-Identity-Proof` to:
- Binance `/api/public/binancee/withdrawal-intent`
- Binance `/api/public/binancee/resolve-address`
- Binance `/api/public/binancee/receipt`

Binance must verify the proof server-to-server and return `environmentId` equal to the verified MT5 account in both approved-intent and resolved-wallet replies. A valid wallet UUID without that same environment is insufficient. Old `tenantId`-only replies fail closed.

Approval also retains the exact request ID and immutable amount/address/source/asset/network checks. HTTP 403 `administrator_review_required` is treated as awaiting approval, with no debit. A resolved same-customer wallet and approved intent are both required before the existing atomic `account_crypto_debit` transaction.

The withdrawal response remains `{ "ok": true, "transfer": { ... } }`. It records a committed debit, not Binance credit confirmation. Stable request-ID retries never debit again. All new unconfirmed receipts remain `delivery: "pending"` with existing backoff; only HTTP 200 and `status: "credited"` change delivery to `"delivered"`. An explicit `ok: false` never confirms credit. Existing terminal failed/delivered/reversed rows are not replayed or reclassified.

Scheduled retries recover the transfer's account connection and mint a fresh proof, independently of trading refresh; there is no global receipt identity.

`GET /api/public/crypto-transfers/<requestId>` retains its current Binance link Bearer plus registered account-token authentication and ownership checks. Its nested transfer now includes `delivery`.

## Verification and limits

- Automated checks use invented accounts/tokens and mocked Binance replies.
- Live MT5 checks activated two temporary zero-funded customers, issued/verified distinct account proofs, rejected missing tokens, rejected A-to-B tampering, denied read-only crypto withdrawal, and rejected both outstanding proofs after revocation.
- No real customer funding, settled transfer or permission was changed.
- Exness/Binance were not edited. Their proof-verification integration and matching `environmentId` replies must be implemented in their own projects before a new cross-app withdrawal can complete.