<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Exness deposits use the existing broker Bearer credential plus account authorization and a durable request-ID receipt in that versioned account; Exness reads authoritative totals instead of mirroring balance writes. Why: retries and concurrent Admin edits must not duplicate funding or create sync loops.

- Funding totals live in each authorized account and are backfilled once from the full balance ledger; history displays live equity without adding floating P/L to settled balance. Why: remote, broker, crypto withdrawals and history retention must reconcile without double-counting profit.

- Rapid simulations use lot-proportional per-position marks and settle using the same rounded execution price as history; optional account limits stop new entries and drain existing positions individually. Why: account totals, displayed fills and broker snapshots must reconcile without batch-wide profit caps.

- Customer access requires a verified MT5 installation plus a reviewed mapping to the Binance central license UUID, revalidated server-side through the central access endpoint; managers alone may view unmapped legacy owner data. Why: preserve old records without treating local license IDs or service credentials as customer identity.
- Per-device view preferences (quotes list, chart symbol/timeframe/lot, UI switches) stay in localStorage. Why: they are personal and must not overwrite other phones.
- The Android app is a thin WebView wrapper around the published site, built from `android/` by `android/build.sh` into `public/downloads/`. Why: the app updates itself whenever the site is republished; only a wrapper change needs a new APK.
- Remote commands use a bearer-secret-verified public receiver and the terminal's existing versioned commit; remote settings live in the authorized account’s JSON record, and private contact fields are removed from snapshots. Why: concurrent local and remote changes must remain atomic without exposing contact data.
- Remote mixed-direction simulation uses per-position marks and the existing position-profit and settlement formulas. Why: buy and sell positions cannot all win at one shared market price.
- The Android build reads app name, colours (web manifest) and APP_HOST at build time; android/keystore.properties + release.keystore must be reused for every APK. Why: updates must install over older versions.
- Licensing is centralized in service-role-only license records; activation binds atomically to a non-extractable browser signing key, and terminal RPCs verify fresh single-use device proofs or a server-validated manager session. Why: a visual lock alone is bypassable, and browsers cannot expose a physical MAC address.
- License-manager credentials are salted password hashes; login uses rate-limited HttpOnly sessions, and identifier changes invalidate sessions. Why: identifiers and authority must never live in client code or be displayed.
- Connected apps must integrate through the central licensing endpoint using server-side proxies and the same registered installation identity; existing remote/broker service secrets remain service-to-service credentials, not customer licenses. Why: per-origin browser identities cannot prove that different websites are on the same physical device.
- Crypto withdrawals record an account-tagged `crypto_transfers` row and debit that account in one DB function (`account_crypto_debit`, delegating to the legacy debit for the owner); receipts to Binancee are an outbox retried by the existing per-minute tick, never re-debiting; reversals must be new compensating entries. Why: debits must be exactly-once and auditable.

- New licensed accounts start empty; existing owner state/history stay in legacy terminal storage, while customer state/history use service-role-only trading_accounts/account_logs. Why: additive isolation must not interrupt or overwrite the owner’s existing funds and positions.
- Connected requests require X-Ecosystem-Tenant, a service credential and a scoped token or fresh licensed proof; resolve internal account IDs from reviewed tenant bindings and reject any conflicting X-Account-Id. Why: central tenant selection is a checked assertion, not authorization, and no service key falls back to owner data.

- Public install metadata uses only default branding; account-specific names/icons are applied locally from authenticated snapshots. Why: an owner or customer changing appearance must not change another account’s app.

- Customer service tokens are exchanged using a fresh device proof, stored as hashes and bound to account, scope and license access version; background receipts identify their account. Why: offline server-to-server updates remain account-isolated and device/permission resets permanently invalidate older tokens.
- Cross-origin customer linking uses short-lived single-use codes generated from a verified MT5 installation and redeemed by the intended app server into scoped tokens; never export a device private key or accept a customer-selected account ID as authority. Why: separate web origins cannot share a non-extractable installation key.

- Keep central installation identity and the bound MT5 device identity separate in tenant mappings; one-time linking codes require a matching recipient tenant and restricted service scopes. Why: separate browser origins cannot share device private keys.
- Quarantine unmapped legacy crypto records and require tenant-tagged Binance address resolution before the existing atomic debit; receipts and verification carry the persisted central tenant. Why: preserve old records and prevent misdirected credits without re-debiting retries.
- Central checks call Binance licenses/access with action check/activate, app mt5, verified subject UUID and DEV-<32 hex> deviceId; only ok:true with tenantId equal to the reviewed mapping authorizes, and 400/401/503 are denials. Why: that is Binance's published contract and the tenant is the customer ID.
