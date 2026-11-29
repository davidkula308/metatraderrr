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
- Bot execution snapshots submitted lot, hold duration, paired-opening cadence and profit range in the shared engine config; the start request opens its first position before acknowledgement. Why: HFT timing must not be silently replaced by hardcoded scalp lifetimes or wait for a later poll.

- The account, positions, admin settings and simulation engine are shared across all devices: the server (`src/lib/trading/terminal.server.ts`) is the only place that advances and saves them; clients send commands and poll snapshots. Why: every phone must show the same account, and trading must continue while no phone is open (a per-minute scheduled call to `/api/public/tick` drives it).
- Per-device view preferences (quotes list, chart symbol/timeframe/lot, UI switches) stay in localStorage. Why: they are personal and must not overwrite other phones.
- Android/iOS presentation uses the device-only interface preference and the same screens, commands and server snapshots. Why: changing appearance must not change accounts or trading behavior.
- Android and iOS Balance menus only navigate to the broker website; they never mutate terminal funding. Why: deposits and withdrawals must remain on the existing verified broker flow.
- Continuous simulations replenish paired entries without waiting for a batch to drain; entry sequence and individual deadlines live in shared state, while explicit single runs retain their entry count. Why: overlapping execution and outcome ratios must survive polling, log retention and device changes.
- Theme resolution lives with the interface helpers and is shared by the shell and tests. Why: default appearance and explicit remote theme overrides must resolve consistently.
- The Android app is a thin WebView wrapper around the published site, built from `android/` by `android/build.sh` into `public/downloads/`. Why: the app updates itself whenever the site is republished; only a wrapper change needs a new APK.
- Remote commands use a bearer-secret-verified public receiver and the terminal's existing versioned commit; remote settings live in that same singleton JSON record, and private contact fields are removed from snapshots. Why: concurrent local and remote changes must remain atomic without exposing contact data.
- Remote mixed-direction simulation uses per-position marks and the existing position-profit and settlement formulas. Why: buy and sell positions cannot all win at one shared market price.
- The Android build reads app name, colours (web manifest) and APP_HOST at build time; android/keystore.properties + release.keystore must be reused for every APK. Why: updates must install over older versions.
- Licensing is centralized in service-role-only license records; activation binds atomically to a non-extractable browser signing key, and terminal RPCs verify fresh single-use device proofs or a server-validated manager session. Why: a visual lock alone is bypassable, and browsers cannot expose a physical MAC address.
- License-manager credentials are salted password hashes; login uses rate-limited HttpOnly sessions, and identifier changes invalidate sessions. Why: identifiers and authority must never live in client code or be displayed.
- Connected apps must integrate through the central licensing endpoint using server-side proxies and the same registered installation identity; existing remote/broker service secrets remain service-to-service credentials, not customer licenses. Why: per-origin browser identities cannot prove that different websites are on the same physical device.
- New crypto withdrawals use the existing account-scoped `account_crypto_debit` transaction for transfer, debit and outbox; receipts retry on the per-minute tick independently of trading refresh, never re-debiting. Reversals require compensating entries. Why: debits must be exactly-once and auditable without changing settled legacy records.
- Crypto intent and transfer IDs share the bounded Exness/Binance identifier schema; replayed parameters must match, and only a 200 acknowledgement with `status: credited` marks delivery complete. Why: correlation must survive retries without false completion or a second debit.
- Crypto customer authority comes from hashed account connections, active versioned licenses, reviewed tenant mappings and a central license check; approved intents and destination ownership are checked server-side. Missing central license/wallet identity fails closed. Why: a shared service credential or wallet address does not identify a customer.
