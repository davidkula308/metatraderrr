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

- Exness deposits use the existing broker Bearer credential and a durable request-ID receipt in the versioned shared account; Exness reads authoritative totals instead of mirroring balance writes. Why: retries and concurrent Admin edits must not duplicate funding or create sync loops.

- Funding totals live in the shared account and are backfilled once from the full balance ledger; history displays live equity without adding floating P/L to settled balance. Why: remote, broker, crypto withdrawals and history retention must reconcile without double-counting profit.

- Rapid simulations use lot-proportional per-position marks and settle using the same rounded execution price as history; optional account limits stop new entries and drain existing positions individually. Why: account totals, displayed fills and broker snapshots must reconcile without batch-wide profit caps.
- Bot execution snapshots submitted lot and profit range; explicit single runs retain submitted hold/cadence, while continuous runs use overlapping 2–3-entry groups and short independent deadlines; Start opens its first position before acknowledgement. Why: continuous execution must not wait for a wave to drain, and single-run contracts remain explicit.

- The server advances and commits terminal state/history only under the verified license account ID; the legacy terminal is reserved for a validated manager, and scheduled ticks advance each account separately. Why: connected devices must share only their customer's environment, never a global customer account.
- Per-device view preferences (quotes list, chart symbol/timeframe/lot, UI switches) stay in localStorage. Why: they are personal and must not overwrite other phones.
- Android/iOS presentation uses the device-only interface preference and the same screens, commands and server snapshots. Why: changing appearance must not change accounts or trading behavior.
- Android and iOS Balance menus only navigate to the broker website; they never mutate terminal funding. Why: deposits and withdrawals must remain on the existing verified broker flow.
- Continuous simulations replenish varied groups without waiting for existing positions to close; entry sequence and deadlines live in account state, while single runs retain their entry count. Why: overlapping execution and outcome ratios must survive polling, retention and device changes.
- Theme resolution drives web safe areas and Android system bars. Why: remote themes must cover the whole screen.
- Android wraps the published site; `android/build.sh` signs into `public/downloads/`. Why: web updates need no new APK, native changes do.
- Copy actions use `src/lib/clipboard.ts` with native/browser fallbacks. Why: WebView clipboard access varies.
- Broker and remote requests require both a service credential and a hashed, versioned customer connection; the verified connection supplies the account ID for every read/write. Why: service secrets identify apps, not customers, and must never authorize a global fallback.
- Remote mixed-direction simulation uses per-position marks and the existing position-profit and settlement formulas. Why: buy and sell positions cannot all win at one shared market price.
- The Android build reads app name, colours (web manifest) and APP_HOST at build time; android/keystore.properties + release.keystore must be reused for every APK. Why: updates must install over older versions.
- Licensing is centralized in service-role-only license records; activation binds atomically to a non-extractable browser signing key, and terminal RPCs verify fresh single-use device proofs or a server-validated manager session. Why: a visual lock alone is bypassable, and browsers cannot expose a physical MAC address.
- License-manager login uses salted hashes and rate limits, with versioned memory-only tokens checked against server hashes; cookies never authorize. Why: reloads must require login; identifier changes revoke tokens.
- Connected apps must integrate through the central licensing endpoint using server-side proxies and the same registered installation identity; existing remote/broker service secrets remain service-to-service credentials, not customer licenses. Why: per-origin browser identities cannot prove that different websites are on the same physical device.
- New crypto withdrawals use the existing account-scoped `account_crypto_debit` transaction for transfer, debit and outbox; receipts retry on the per-minute tick independently of trading refresh, never re-debiting. Reversals require compensating entries. Why: debits must be exactly-once and auditable without changing settled legacy records.
- Crypto intent and transfer IDs share the bounded Exness/Binance identifier schema; replayed parameters must match, and only a 200 acknowledgement with `status: credited` marks delivery complete. Why: correlation must survive retries without false completion or a second debit.
- New crypto authority uses active versioned account connections and five-minute HMAC MT5 identity proofs; Binance intent/wallet replies must match the MT5 environment. Verify current connection/license/login on proof checks and per-account receipt retries; preserve legacy mappings/records. Why: service keys and wallet addresses are not customer identity.
- Customer activation uses the existing atomic Customer ID/license/device binding; app connection tokens are issued only after a fresh device proof and stay server-side in connected apps. Why: human-readable IDs are labels, not credentials, and each app installation must remain license-bound.
- Canvas charts observe document theme changes; account surfaces honour dark tokens and personal install manifests use verified snapshots. Why: canvas and locally shadowed colours do not inherit themes, and public owner branding must not overwrite customer branding.
- Manager-issued single-use link codes are redeemed server-to-server at /api/public/account-pairing for a scoped account token. Why: apps get customer tokens without license keys.
- The Exness withdrawal link (`/api/public/withdrawal-link/debit`) has its own key plus timestamped HMAC over the raw body, resolves the customer only from `X-Account-Token`, and debits through `account_crypto_debit` with channel `link`; link transfers are never sent by the receipt retry. Why: Exness credits Binance itself, so MT5 must debit once and not deliver twice.
