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
- Theme resolution lives with the interface helpers and is shared by the shell and tests. Why: default appearance and explicit remote theme overrides must resolve consistently.
- The Android app is a thin WebView wrapper around the published site, built from `android/` by `android/build.sh` into `public/downloads/`. Why: the app updates itself whenever the site is republished; only a wrapper change needs a new APK.
- Broker and remote requests require both a service credential and a hashed, versioned customer connection; the verified connection supplies the account ID for every read/write. Why: service secrets identify apps, not customers, and must never authorize a global fallback.
- Remote mixed-direction simulation uses per-position marks and the existing position-profit and settlement formulas. Why: buy and sell positions cannot all win at one shared market price.
- The Android build reads app name, colours (web manifest) and APP_HOST at build time; android/keystore.properties + release.keystore must be reused for every APK. Why: updates must install over older versions.
- Licensing is centralized in service-role-only license records; activation binds atomically to a non-extractable browser signing key, and terminal RPCs verify fresh single-use device proofs or a server-validated manager session. Why: a visual lock alone is bypassable, and browsers cannot expose a physical MAC address.
- License-manager credentials are salted password hashes; login uses rate-limited HttpOnly sessions, and identifier changes invalidate sessions. Why: identifiers and authority must never live in client code or be displayed.
- Connected apps must integrate through the central licensing endpoint using server-side proxies and the same registered installation identity; existing remote/broker service secrets remain service-to-service credentials, not customer licenses. Why: per-origin browser identities cannot prove that different websites are on the same physical device.
- New crypto withdrawals use the existing account-scoped `account_crypto_debit` transaction for transfer, debit and outbox; receipts retry on the per-minute tick independently of trading refresh, never re-debiting. Reversals require compensating entries. Why: debits must be exactly-once and auditable without changing settled legacy records.
- Crypto intent and transfer IDs share the bounded Exness/Binance identifier schema; replayed parameters must match, and only a 200 acknowledgement with `status: credited` marks delivery complete. Why: correlation must survive retries without false completion or a second debit.
- Crypto customer authority comes from hashed account connections, active versioned licenses, reviewed tenant mappings and a central license check; approved intents and destination ownership are checked server-side. Missing central license/wallet identity fails closed. Why: a shared service credential or wallet address does not identify a customer.
- Customer activation uses the existing atomic Customer ID/license/device binding; app connection tokens are issued only after a fresh device proof and stay server-side in connected apps. Why: human-readable IDs are labels, not credentials, and each app installation must remain license-bound.
- Canvas charts observe document theme changes; account surfaces honour dark tokens and personal install manifests use verified snapshots. Why: canvas and locally shadowed colours do not inherit themes, and public owner branding must not overwrite customer branding.
- One-time app link codes are issued by the license manager per activated license and redeemed server-to-server at /api/public/account-pairing with the target's service key, returning a scoped account token. Why: connected apps need a customer token without handling license keys.
