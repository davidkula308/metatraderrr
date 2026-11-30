# Crypto transfer rules
- The Exness withdrawal link (`/api/public/withdrawal-link/debit`) has its own key plus timestamped HMAC over the raw body, resolves the customer only from `X-Account-Token`, and debits through `account_crypto_debit` with channel `link`; link transfers are never sent by the receipt retry. Why: Exness credits Binance itself, so MT5 must debit once and not deliver twice.
