# New-device activation check

## Rule
A valid full customer license and matching Customer ID must activate a new device within its allowance, remain saved after reopening, and never open another customer's account. Copying the values must not introduce a false rejection.

## Checked locations
- Customer activation screen (`LicenseGate`): read and exercised at 457 × 804. Fixed paste handling before a single-line input removes clipboard line breaks. Each field extracts its own value from License Manager's paired clipboard text.
- License Manager generated-key copy, full-key copy, Customer ID copy, existing-key activation and new-key activation (`LicensesScreen`): read. The generated-key copy contains both labeled values. Existing/new current-device actions use the shared signed activation client and do not depend on typed credentials; no authority checks changed.
- Shared activation client and opening/current-device checks (`client.ts`): read and tested. Normalizes credentials, signs device proofs, verifies server admission before saving identity, and retains saved activation after reload. Manager sessions remain memory-only.
- Public licensing HTTP route: read; delegates to the same handler for browser/Android and connected-app requests.
- Licensing handler: read and tested. Fixed normalization before schema length checks for all callers. Invalid input now identifies the field rather than returning only “Invalid license request.” Logs contain issue paths/codes only. Signature, nonce, customer ownership and manager checks remain enforced.
- Live `customer_license_bind` and `manager_activate_current_device` database functions: read. Atomic binding checks matching customer, license status/expiry, app allowance, device allowance and conflicting registrations. No schema or stored customer records changed.
- Android wrapper JavaScript, local storage and confirmation support: relevant code read. It loads the same web activation screen; no independent native activation handler. Physical installation was not exercised.
- Background execution: activation is performed only by the licensing endpoint; no new automatic activation or background registration introduced.

## Evidence and limits
233 automated tests pass; latest app build is OK. A temporary license with two slots accepted the manager's copied text on two independent fresh browser contexts, both reopened with saved activation, and the third context was rejected by the unchanged allowance. Temporary license revoked afterward.

The original rejected request is unavailable and production logs contain no validation details for it, so its exact malformed field cannot be confirmed. This repairs a demonstrable clipboard mismatch and adds safe diagnostics for any remaining failure; it does not claim physical-phone or published-version verification. Existing balances, trades, history, app links, customer settings and permissions were not modified.