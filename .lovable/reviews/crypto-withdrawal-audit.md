# Simulated withdrawal audit

## Rule
Only the approved customer's own account can be debited, once, for the approved amount and destination. Approval and notifications do not move funds. Success requires a durable debit and Binance's `credited` acknowledgement. Existing settled records must remain unchanged.

## Checked paths

| Place | Evidence and outcome |
| --- | --- |
| MT5 broker crypto POST | Read and repaired: service Bearer plus a customer-scoped connection, current license version, reviewed mapping and central license ID are required. No shared-account fallback. |
| Customer-scoped broker GET | Read and added: reads the verified account's durable state, not the shared account or a browser balance. Legacy service-only reads and non-crypto actions remain unchanged to preserve existing connections. |
| Transfer verification GET | Read: authenticated with BINANCEE_LINK_KEY, validates the shared intent-ID format, returns only the persisted transfer. No inferred debit. |
| Withdrawal calculation and replay | Read and tested: rejects fractional cents, changed amount/address, unsupported asset/network and insufficient funds. Stable ID is retained. |
| Database functions `account_crypto_debit`, `crypto_transfer_debit`, `tenant_bind_transfer` | Read from live definitions: account transaction locks the request ID, uses versioned account state, inserts transfer/outbox and logs atomically; tenant trigger refuses absent mappings. No schema, permissions or settled rows were changed. The legacy global function is no longer a new-crypto entry point. |
| Receipt sender, delivery updates, pending-row scanner | Read and repaired: only pending debited rows are delivered; acknowledgements must be 200/credited; permanent parameter conflicts stop delivery without undoing the debit; delivery persistence failures retain pending work. |
| Per-minute tick | Read and repaired: receipt processing continues even if the trading refresh fails. Each failed delivery row cannot block others. No new schedule or duplicate debit job. |
| MT5 Trade, History, Runner and terminal functions | Read: displayed balances come from server snapshots. They do not create Binance receipts or count approval as a debit. Their existing shared-account transport is unchanged, so complete customer-scoped screen synchronization remains blocked until the existing customer account integration is connected. |
| Remote receiver and account view | Read: reads the same legacy server terminal. No crypto receipt/debit path. Existing trading and appearance controls are unchanged; no claim of customer-scoped Remote synchronization. |
| Exness withdrawal functions, watcher, store and simulator adapter | Read-only snapshot: approval recheck exists, but the adapter expects an account response rather than MT5's nested transfer reply; watcher removes pending work during processing and shows a top popup. Exness uses its own license session, not MT5 customer connection authority. Must be repaired in Exness. |
| Binance intent, resolve-address, license access, receipt core and server adapter | Read-only snapshot: intent upsert checks unchanged parameters; credit verifies MT5's durable record and deduplicates via its existing credit function. License access omits the central license UUID; address resolution omits the wallet customer's license UUID. Those two responses must expose verified identity server-to-server before MT5 can authorize a new customer debit. Binance wallet opening funds remain entirely separate and untouched. |

## Live findings and blockers

- The reported `withdrawal_1ec95743f6564e0bafc1af1a33e6a00b` and amount 26.55 have no matching MT5 transfer; no historical replay was performed.
- Four customer account rows and zero reviewed tenant bindings were found. Mapping may not be inferred from an address, customer name, or a service key.
- MT5 now safely refuses new crypto debits until customer authority is supplied. Existing ordinary withdrawals and existing settled transfers are unchanged.
- Exness must forward its registered MT5 `X-Account-Token` server-side. Binance's existing license access response must include its verified `licenseId`, and its existing resolve-address response must include the wallet owner's verified central-license `tenantId`. Missing identity returns an explicit error rather than permitting a debit.
- Owner-reviewed mappings must be provided through the existing mapping process; no mappings, licenses, sessions or tokens were created or rebound automatically.
- New licensed-customer end-to-end verification and Exness publishing cannot be completed from this project's read-only access. No before/after wallet figures are claimed.