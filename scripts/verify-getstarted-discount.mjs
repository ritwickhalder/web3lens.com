#!/usr/bin/env node
/**
 * Checks the GETSTARTED auto-discount against the live Paddle account (read-only:
 * GET requests and pricing previews only, nothing is created or changed).
 *
 *   PADDLE_API_KEY=... [PADDLE_ENVIRONMENT=production|sandbox] \
 *     node scripts/verify-getstarted-discount.mjs --eligible pri_monthly --ineligible pri_yearly,pri_lifetime
 *
 * Reports, and exits 1 on a hard failure:
 *  - the discount: active, 10% percentage, usable at checkout, which prices it is
 *    restricted to, and whether it recurs (that decides the renewal amount);
 *  - each price: amount, billing cycle and tax mode (must not be tax-inclusive);
 *  - a pricing preview per price and country: subtotal, discount, tax, total and the
 *    renewal amount, so the checkout breakdown can be read before going live.
 */

const args = process.argv.slice(2)
const arg = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? '' : String(args[i + 1] ?? '')
}
const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean)

const CODE = 'GETSTARTED'
const PERCENT = 10
const key = process.env.PADDLE_API_KEY
const env = (process.env.PADDLE_ENVIRONMENT || process.env.NEXT_PUBLIC_PADDLE_ENVIRONMENT || 'production').toLowerCase()
const base = env === 'sandbox' ? 'https://sandbox-api.paddle.com' : 'https://api.paddle.com'
const eligible = list(arg('--eligible'))
const ineligible = list(arg('--ineligible'))
const countries = list(arg('--countries') || 'US:10001,GB,DE,IN')

if (!key || eligible.length === 0) {
  console.error('Usage: PADDLE_API_KEY=... node scripts/verify-getstarted-discount.mjs --eligible pri_... [--ineligible pri_...,pri_...] [--countries US:10001,GB]')
  process.exit(2)
}

let failed = false
const fail = (msg) => { failed = true; console.log(`  FAIL ${msg}`) }
const warn = (msg) => console.log(`  WARN ${msg}`)
const ok = (msg) => console.log(`  ok   ${msg}`)
const check = (cond, okMsg, failMsg) => (cond ? ok(okMsg) : fail(failMsg))

async function paddle(path, body) {
  const res = await fetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`${res.status} ${path}: ${json?.error?.detail || res.statusText}`)
  return json.data
}

const money = (minor, cur) => `${(Number(minor) / 100).toFixed(2)} ${cur}`

console.log(`Paddle ${env}: ${base}\n\nDiscount ${CODE}`)
const discounts = await paddle(`/discounts?code=${CODE}&status=active,archived`)
const discount = (discounts || []).find((d) => String(d.code).toUpperCase() === CODE)
if (!discount) {
  fail(`no discount with code ${CODE}`)
} else {
  check(discount.status === 'active', 'active', `status is ${discount.status}`)
  check(discount.enabled_for_checkout, 'enabled for checkout', 'not enabled for checkout (Paddle.js discountCode will be refused)')
  check(discount.type === 'percentage' && Number(discount.amount) === PERCENT,
    `${PERCENT}% percentage discount`, `expected ${PERCENT}% percentage, found ${discount.type} ${discount.amount}`)
  if (discount.expires_at) warn(`expires ${discount.expires_at}`)
  if (discount.usage_limit != null) warn(`usage limit ${discount.usage_limit} (used ${discount.times_used ?? '?'})`)
  console.log(`  info recurring: ${discount.recur ? `yes, ${discount.maximum_recurring_intervals ? `${discount.maximum_recurring_intervals} renewal(s)` : 'every renewal'}` : 'no — first payment only, renewals at full price'}`)
  const restrict = discount.restrict_to || []
  if (restrict.length === 0) {
    warn('not restricted to any price: a buyer could type GETSTARTED by hand on other plans. Restrict it to the $2.99/month price(s) in Catalog → Discounts.')
  } else {
    for (const id of eligible) check(restrict.includes(id), `restricted to ${id}`, `restrict_to does not include eligible price ${id}`)
    for (const id of ineligible) if (restrict.includes(id)) fail(`restrict_to includes ineligible price ${id}`)
  }
}

for (const [label, ids] of [['eligible', eligible], ['ineligible', ineligible]]) {
  for (const id of ids) {
    console.log(`\nPrice ${id} (${label})`)
    const price = await paddle(`/prices/${id}`)
    const cur = price.unit_price.currency_code
    const cycle = price.billing_cycle ? `${price.billing_cycle.frequency} ${price.billing_cycle.interval}` : 'one-time'
    console.log(`  info ${money(price.unit_price.amount, cur)} / ${cycle}, tax_mode ${price.tax_mode}, status ${price.status}`)
    const isMonthly299 = price.unit_price.amount === '299' && cur === 'USD' && price.billing_cycle?.interval === 'month' && price.billing_cycle?.frequency === 1
    if (label === 'eligible' && !isMonthly299) fail('is not $2.99 USD every 1 month: the site code would discount the wrong plan')
    if (label === 'ineligible' && isMonthly299) warn('is $2.99 USD every 1 month: it should get GETSTARTED too')
    if (price.tax_mode === 'internal') fail('tax_mode is internal (tax-inclusive); it must be exclusive so tax is added on top')
    else if (price.tax_mode === 'account_setting') warn('tax_mode follows the account setting: check Paddle → Checkout settings says prices exclude tax')
    else ok('tax-exclusive')

    if (!discount) continue
    for (const c of countries) {
      const [country_code, postal_code] = c.split(':')
      const preview = await paddle('/pricing-preview', {
        items: [{ price_id: id, quantity: 1 }],
        discount_id: discount.id,
        address: { country_code, ...(postal_code ? { postal_code } : {}) },
      }).catch((e) => ({ error: e.message }))
      if (preview.error) { warn(`${country_code}: ${preview.error}`); continue }
      const line = preview.details.line_items[0]
      const t = line.totals
      const pc = preview.currency_code
      const unit = Number(line.unit_totals?.subtotal ?? t.subtotal)
      const expected = Math.round((unit * PERCENT) / 100)
      const got = Number(t.discount)
      console.log(`  info ${country_code}: subtotal ${money(t.subtotal, pc)} − discount ${money(t.discount, pc)} + tax ${money(t.tax, pc)} = ${money(t.total, pc)}`
        + `; renewal ${money(Number(t.subtotal) - (discount.recur ? got : 0), pc)} + tax`)
      if (label === 'eligible') {
        check(Math.abs(got - expected) <= 1, `${country_code}: ${PERCENT}% off applied`, `${country_code}: discount ${got}, expected ≈ ${expected}`)
        check(Number(t.tax) >= 0 && Number(t.total) === Number(t.subtotal) - got + Number(t.tax),
          `${country_code}: tax added on top of the discounted subtotal`, `${country_code}: total ${t.total} ≠ subtotal − discount + tax`)
      } else if (got > 0) {
        warn(`${country_code}: Paddle would accept GETSTARTED on this price if typed by hand (the site never sends it here)`)
      }
    }
  }
}

console.log(failed ? '\nFAILED' : '\nAll checks passed')
process.exit(failed ? 1 : 0)
