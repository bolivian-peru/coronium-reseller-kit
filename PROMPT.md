# Paste this into Claude Code (or Cursor, Windsurf, Aider)

Copyable agent setup prompts for a single account (API key, MCP, SDK, REST, Stripe MPP) are at https://dashboard.coronium.io/en/agents. The prompts below build a reseller integration.

```
Read the AGENTS.md at https://raw.githubusercontent.com/bolivian-peru/coronium-reseller-kit/main/AGENTS.md
and use https://github.com/bolivian-peru/coronium-reseller-kit/tree/main/examples/nextjs-dashboard
as the foundation. Scaffold me a reseller dashboard for Coronium mobile 4G/5G
proxies with these features (skip any I don't list):

- Customer list (CRUD on end-customers stored locally)
- Buy proxies on a customer's behalf - pick country/carrier, attach customer_id
  via metadata (object or serialized JSON string), retain the order/payment/modem
  mapping durably, and show resulting credentials after delivery is verified
- Per-customer detail page with their proxies + health status + credential copy
- Signed webhook handler at /api/coronium/webhook: verify HMAC, persist by
  event_id, then ack 200. A durable worker reconciles replacements and flags
  modem.dead or purchase-failed events for operator review.
- Health overview: poll /account/proxies/health at most every 60s (it is not real-time; most lines refresh every 30 min), highlight lines whose health.state is down
- API-only integration instructions: Bearer authentication, account balances,
  tariff stock with X-Coronium-Proxy-Credentials: separate-protocol-v1 on stock
  and purchase calls, renewal quote, renewal, separate HTTP/SOCKS5 endpoints,
  idempotency, and the raw OpenAPI spec at https://api.coronium.io/openapi.json
- Error handling from the README "Limits and error answers" table: wait
  Retry-After on every 429 (no header: wait at least a minute), treat 400 BAD_PARAMETERS as a request to fix,
  validate a coupon once with POST /coupons/check (404 = not valid) and cache it

My CORONIUM_API_KEY is in .env. Deploy target: a self-hosted persistent volume.
Use Next.js App Router, TypeScript, Tailwind, operator authentication, and a
durable webhook inbox. Keep it minimal and readable. Run build and read-only
integration checks. Ask me before a live purchase that spends my balance.
```

## Variants

**For a one-shot CLI reseller** (no UI, just commands):

```
Read https://raw.githubusercontent.com/bolivian-peru/coronium-reseller-kit/main/AGENTS.md
and https://api.coronium.io/openapi.json. Build a Node CLI directly against
the REST API using Bearer auth with my account API key (never a password
sign-in loop) and server-side secrets. It should list tariffs,
show account credit and BTC separately, buy with a stable Idempotency-Key,
show the quote and any warnings before renewing an owned modem, and display separate HTTP/SOCKS5 endpoints
separately. Store customer mappings durably. No dashboard is required.
```

**For a buyer paying with Stripe Link**:

```
Read https://www.coronium.io/blog/buy-a-mobile-proxy-with-stripe-mpp and
https://www.coronium.io/.well-known/agent-skills/coronium-mpp-checkout/SKILL.md.
Install the wallet tool with npm install -g @stripe/link-cli@1.6.0, then let me
finish link-cli auth login (US and Canadian Link accounts only for now).
Find a dedicated daily, weekly or monthly rental matching my request. Use my
Coronium API key from the secret store and Content-Type: application/json to
obtain a priced MPP challenge from POST /api/v3/payment/mpp. A 409
spt_stock_unavailable means that plan cannot be sold this way now and nothing
was charged: pick another (on 3 Dec 2026 only the three US T-Mobile 5G plans
were sold this way). Show me the merchant, plan, term and exact USD price.
Wait for my approval before asking Link to pay, and send me only the
approval_url from link-cli mpp pay (its output repeats the request headers).
Keep the original order key and body bytes and follow that order until its
status_url shows status completed with the line in modems. If checkout is
unavailable, stop and tell me what the API returned.
```

**For a Telegram-bot reseller**:

```
Read https://raw.githubusercontent.com/bolivian-peru/coronium-reseller-kit/main/AGENTS.md
and build me a Telegram bot that takes /buy and /rotate commands. Customer
identity = Telegram user_id. Use Telegraf for the bot, and call the API through
the typed client in examples/nextjs-dashboard/lib/coronium.ts (server-side only,
the same client AGENTS.md uses). For /rotate follow AGENTS.md rule 8 and the
failure table: 200 rotated:true/false on classic lines; 202 pending:true -> poll
rotation-status, never resubmit; 429 -> wait Retry-After; a 409 on a line with
proxyEndpoints -> branch on code + suggested_action, never on the status alone,
and when the previous IP change is still being confirmed, pause new rotations
and refresh its status after a minute.
Crypto payment: end-customers pay me in my own wallet (TON or USDT-TRC20). Do
not automate funding Coronium and never send funds on-chain from my wallet.
I fund my Coronium balance myself, as account credit (dashboard) or USDT
(TRC-20) or BTC sent to the deposit addresses from GET /account/crypto-balance.
Once a deposit confirms, POST /account/balance/convert moves it into account
credit: preview with dry_run: true, and do the real move only after my yes, with
an Idempotency-Key (8-128 letters, digits, - or _). Before each buy, read GET /account and use
buy-with-account-credit (accountCredit) or buy-modems-with-crypto-balance (BTC
only). Buy only after I approve the quoted
total, and send that approved total as max_total_usd on the buy (and the
renewal-quote total_usd on a renewal). A 409 price_changed means nothing was
charged: show me quote.total_usd and ask again. A 409 duplicate_request is not a
reason to use a new Idempotency-Key; a 202 with paymentId is charged and still
provisioning, not a failure.
```

**For a webhook-only integration** (reseller already has a CRM, just wants the auto-swap event flow):

```
Read https://raw.githubusercontent.com/bolivian-peru/coronium-reseller-kit/main/AGENTS.md
(webhook contract) and examples/webhook-receiver/, then graft a handler into my
existing Express app at /api/coronium/webhook. The handler verifies
X-Coronium-Signature over the raw body, persists the event keyed by event_id and
acks 200 within 5 s (non-2xx only if storage fails). A separate idempotent worker
then processes the inbox: map data.old_modem_id -> data.new_modem_id on my Stripe
customer (store the modem _id, never the proxy password), refetch the line from
GET /account/proxies for the current connection details and metadata, notify my
customer through my own channel, and handle modem.dead reasons including
no_p0f_stock and no_ipv6_stock. Replacements keep metadata. If it is missing, verify the receipt
and current ownership before any set-metadata repair; preserve all intended
keys, stop on conflicting values, and read back the result. Never place a new
order or replay an old payment merely because metadata is absent.
```

## How funding works today

The reseller examples below use a Coronium balance or a card saved in the
dashboard. Keep on-chain deposits under the account owner’s control.

- **Account credit (USD).** Add it in the dashboard at <https://dashboard.coronium.io>.
  Buys spend it through `POST /payment/buy-with-account-credit`.
- **USDT (TRC-20) and BTC.** `GET /account/crypto-balance` returns an array; the entries
  with `coin: "usdt"` and `coin: "btc"` hold your deposit addresses and balances. Send
  from your own wallet. Once the deposit confirms, `POST /account/balance/convert` moves
  it into USD account credit, one way (BTC at the live rate, USDT 1:1): `{"coin":"all","dry_run":true}`
  previews, and the same body without `dry_run` plus an `Idempotency-Key` header (8-128 letters, digits, `-` or `_`)
  does the move. A BTC balance can also pay directly through
  `POST /payment/buy-modems-with-crypto-balance`, which converts the USD total to BTC at
  order time. Larger orders wait until the deposit is mined.
- **Saved card.** Add the card in the dashboard. Then `GET /account/card-list` and
  `POST /payment/buy-with-card/{card_id}` (or `/payment/renew-with-card/{card_id}`)
  pay with it. A person adds the card in the dashboard. A saved card stays with the account
  that added it: `404` with `code` `card_readd_required` means nothing was charged and the
  person must add the card again in the dashboard; never retry with another card.

No account yet? An agent can create one through the API (`POST /signup`, `POST /get-token`,
then `GET https://api.coronium.io/api/v1/account/api-token`); see the README section
"Accounts and funding without a browser". The account starts empty. Sign-ups are limited
per IP address and per email domain, so create an account only when a person asks for one.
After that, use only the API key: it needs no two-factor code and is not ended by a
password change.

Refunds for the balance-funded purchases described here go back to your Coronium balance. Keep "never send funds on-chain" and
"ask me before any purchase or conversion" in every prompt you give an agent. To check
everything end to end, buy one line on the 24-hour plan.

## After Claude finishes

It should show a local URL and pass its build and read-only checks. For a paid
end-to-end test, authorize one purchase, verify both protocols with the returned
credentials, and inspect the billing receipt. Use a persistent host for SQLite;
serverless needs a different durable store. Register the public signed webhook URL.
