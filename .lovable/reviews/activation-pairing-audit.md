# Activation and pairing review

## Rules
One license remains restricted to one device. A valid Customer ID/key activates its customer, never the manager's owner account. An explicit manager action may replace the current installation's license without moving balances, trades or history. A paired bot must read a fresh customer account before submitting settings.

## Checked code and outcomes
| Place | Result |
| --- | --- |
| Device license form, Retry, periodic and visibility checks (`LicenseGate`) | Uses the shared verified activation flow. Fixed premature local identity installation. Live normal activation succeeded, including lowercase input; another device was rejected. |
| Manager generation, existing license cards, current-device activation (`Licenses`) | Added confirmed activation beside the generated key and on existing cards. Requires manager authority; another registered device must first be reset. Live replacement selected the new customer and rejected the previous license proof. |
| Browser device identity, signed headers and activation (`client`, `middleware`) | Non-extractable key stays in device storage. Shared helper checks the new license before saving it and clears cached customer state. |
| Licensing endpoint, manager session, normal bind and check (`licensing.server`) | Fixed manager-cookie precedence: explicit customer proof wins. Current-device action validates manager and fresh simulator proof. Ordinary activation still uses the existing atomic Customer ID/key bind. |
| Database `customer_license_bind`, `reset_customer_devices`, `account_pairing_claim`; device/version and label triggers | Read their definitions. Existing bind rejects mismatched IDs and devices; reset invalidates connections; pairing checks status/device/version/app and consumes the code once. Existing rules remain unchanged. |
| New `manager_activate_current_device` database function | Atomically validates target, detaches only this installation's old simulator registration, invalidates old connections, then uses existing bind. Target already assigned elsewhere is rejected. Transaction errors roll back registration changes. No customer account or settled record updates. Service-only execution grant. |
| Terminal server functions, Admin history operations, shared Runner and store | Read code. All screen data and commands use the verified account ID; clear operations remain scoped. Successful replacement clears the old cache and reloads the app. |
| Quotes, Charts, Trade, History, Accounts and Settings | Use the shared root license gate and account Runner rather than separate activation implementations. Gate and Runner code read; activation return to Quotes observed. No unrelated presentation changes. |
| Pairing endpoint and `pairing.server` | Read code. Service credential plus single-use manager-issued code supplies only the scoped account token. Live generated code redeemed successfully; repeat redemption rejected. |
| Remote GET, POST and empty connection checks | Both route paths call `remoteAccountView`. Fixed absent `config.botRunning` on fresh accounts and stale true after completion. Reads now always expose authoritative boolean running state. |
| Broker view and broker GET/POST | Read code. Account token and license version remain required; response shape, funding and trade commands unchanged. |
| Crypto authority and transfer verification | Read `access.server` and transfer verification route. Continue requiring account connection, license version and reviewed identity; no changes to debit or delivery behavior. |
| Scheduled tick and account load/commit/history | Read code. Advances accounts separately; receipt retries continue independently and do not change settled records. Device replacement does not delete or merge account storage. |
| HFT pairing, test connection and account-read schema | Read-only snapshot inspected. Pairing saves token then rejects fresh MT5 snapshots lacking a boolean `config.botRunning`. MT5 compatibility repaired; no HFT files modified. HFT's own signed-in browser flow remains unverified. |

## Verification
- All 143 tests passed, including activation authority, customer isolation, one-device rules and remote account format.
- Browser: normal activation, current-device activation, replacement, old-proof rejection, one-license/one-device rejection, real code redemption and scoped remote read passed.
- Temporary test licenses revoked. No trading or funding commands sent; no existing settled records modified.
- MT5 must be published before the separate HFT app receives this response repair. Generate a new one-time code, since the failed pairing attempt may have already consumed its previous code.