import Stripe from 'stripe'
import prisma from './prisma'

/**
 * Admin gym summary — powers GET /api/admin/gyms/summary.
 *
 * Live from the DB on every request:
 *   activeCount, overdueCount, and the MRR estimate (ACTIVE + OVERDUE members
 *   × their price's monthly amount; price amounts come from an in-process
 *   cache filled by refresh, since Stripe prices are immutable).
 *
 * From GymSummaryCache only (written by refreshGymSummaries, never inline):
 *   mrrExactCents   — sum of live Stripe subscriptions (active/past_due, not
 *                     paused), quantities and subscription-level coupons applied
 *   foreignSubCount — non-terminal subs not created by our Connect app
 *                     (application !== STRIPE_CLIENT_ID); the API can't mutate them
 *   seamStuckCount  — Seam access codes in "setting" created > 1h ago
 *                     (Seam has no "status since"; created_at is the proxy)
 *
 * Strictly read-only against Stripe and Seam.
 */

export const STALE_AFTER_MS   = 10 * 60 * 1000
const REFRESH_LEASE_MS        = 5 * 60 * 1000     // claim expiry; also the retry backoff after a failure
const EXTERNAL_TIMEOUT_MS     = 60 * 1000
const SEAM_STUCK_AFTER_MS     = 60 * 60 * 1000
const SEAM_API                = 'https://connect.getseam.com'
const NEVER                   = new Date(0)

// ── Price amounts (immutable in Stripe → safe to cache for the process lifetime)

const priceMonthlyCents = new Map()   // priceId → monthly cents | null (non-recurring / no unit amount)

export function toMonthlyCents(unitAmount, interval, intervalCount = 1) {
  if (unitAmount == null || !interval) return null
  const n = Math.max(1, intervalCount || 1)
  const perMonth = { day: 365 / 12, week: 52 / 12, month: 1, year: 1 / 12 }[interval]
  if (perMonth == null) return null
  return (unitAmount * perMonth) / n
}

const priceToMonthly = price => toMonthlyCents(price.unit_amount, price.recurring?.interval, price.recurring?.interval_count)

// ── Live DB numbers ───────────────────────────────────────────────────────────

/**
 * Per gym: { activeCount, overdueCount, mrrEstimateCents | null }.
 * mrrEstimateCents is null when a member's price amount isn't cached yet
 * (e.g. right after a restart) — the route falls back to the cached snapshot.
 */
export async function liveDbSummary(gymIds) {
  const [counts, billed] = await Promise.all([
    prisma.member.groupBy({
      by:     ['gymId', 'status'],
      where:  { gymId: { in: gymIds }, status: { in: ['ACTIVE', 'OVERDUE'] } },
      _count: { id: true },
    }),
    prisma.member.groupBy({
      by:     ['gymId', 'priceId'],
      where:  { gymId: { in: gymIds }, status: { in: ['ACTIVE', 'OVERDUE'] }, priceId: { not: null } },
      _count: { id: true },
    }),
  ])

  const out = Object.fromEntries(gymIds.map(id => [id, { activeCount: 0, overdueCount: 0, mrrEstimateCents: 0 }]))
  for (const r of counts) {
    if (r.status === 'ACTIVE')  out[r.gymId].activeCount  = r._count.id
    if (r.status === 'OVERDUE') out[r.gymId].overdueCount = r._count.id
  }
  for (const r of billed) {
    const o = out[r.gymId]
    if (o.mrrEstimateCents == null) continue
    if (!priceMonthlyCents.has(r.priceId)) { o.mrrEstimateCents = null; continue }
    o.mrrEstimateCents += (priceMonthlyCents.get(r.priceId) ?? 0) * r._count.id
  }
  for (const o of Object.values(out)) if (o.mrrEstimateCents != null) o.mrrEstimateCents = Math.round(o.mrrEstimateCents)
  return out
}

// ── External reads (refresh only) ─────────────────────────────────────────────

function withTimeout(promise, label) {
  let t
  return Promise.race([
    promise,
    new Promise((_, reject) => { t = setTimeout(() => reject(new Error(`${label} timed out`)), EXTERNAL_TIMEOUT_MS) }),
  ]).finally(() => clearTimeout(t))
}

const MRR_STATUSES      = new Set(['active', 'past_due'])
const TERMINAL_STATUSES = new Set(['canceled', 'incomplete_expired'])

function subscriptionMonthlyCents(sub) {
  if (!MRR_STATUSES.has(sub.status) || sub.pause_collection) return 0
  let total = 0
  let invoiceInterval = null
  for (const item of sub.items?.data ?? []) {
    const m = priceToMonthly(item.price)
    if (m == null) continue
    total += m * (item.quantity ?? 1)
    invoiceInterval ??= item.price.recurring
  }
  const coupon = sub.discount?.coupon
  if (coupon?.percent_off) total *= 1 - coupon.percent_off / 100
  else if (coupon?.amount_off && invoiceInterval) {
    total -= toMonthlyCents(coupon.amount_off, invoiceInterval.interval, invoiceInterval.interval_count) ?? 0
  }
  return Math.max(0, total)
}

async function readStripe(gym, memberPriceIds) {
  if (!gym.stripeSecretKey) return { mrrExactCents: null, foreignSubCount: null }
  const stripe = new Stripe(gym.stripeSecretKey, { apiVersion: '2024-06-20' })
  const appId  = process.env.STRIPE_CLIENT_ID

  let mrr = 0, foreign = 0
  for await (const sub of stripe.subscriptions.list({ status: 'all', limit: 100 })) {
    if (TERMINAL_STATUSES.has(sub.status)) continue
    for (const item of sub.items?.data ?? []) {
      if (item.price?.id && !priceMonthlyCents.has(item.price.id)) priceMonthlyCents.set(item.price.id, priceToMonthly(item.price))
    }
    mrr += subscriptionMonthlyCents(sub)
    const subApp = typeof sub.application === 'string' ? sub.application : sub.application?.id
    if (!appId || subApp !== appId) foreign++
  }

  // Member prices not seen on any live subscription (e.g. member row points at
  // an archived price) — retrieve once; amounts never change.
  const missing = memberPriceIds.filter(id => !priceMonthlyCents.has(id))
  await Promise.all(missing.map(async id => {
    try { priceMonthlyCents.set(id, priceToMonthly(await stripe.prices.retrieve(id))) }
    catch { priceMonthlyCents.set(id, null) }   // deleted / other account: contributes 0
  }))

  return { mrrExactCents: Math.round(mrr), foreignSubCount: foreign }
}

async function readSeam(gym) {
  if ((gym.accessProvider ?? 'SEAM') !== 'SEAM' || !gym.seamApiKey || !gym.seamDeviceId) return { seamStuckCount: null }
  const r = await fetch(`${SEAM_API}/access_codes/list`, {
    method:  'POST',
    headers: { Authorization: `Bearer ${gym.seamApiKey}`, 'Content-Type': 'application/json' },
    body:    JSON.stringify({ device_id: gym.seamDeviceId }),
  })
  if (!r.ok) throw new Error(`seam access_codes/list ${r.status}`)
  const { access_codes: codes = [] } = await r.json()
  const cutoff = Date.now() - SEAM_STUCK_AFTER_MS
  return { seamStuckCount: codes.filter(c => c.status === 'setting' && Date.parse(c.created_at) < cutoff).length }
}

// ── Refresh ───────────────────────────────────────────────────────────────────

const inFlight = new Map()   // gymId → promise (this process)

/** Atomically claim a gym's refresh across processes; false if one is in flight / backing off. */
async function claim(gymId) {
  await prisma.gymSummaryCache.upsert({
    where:  { gymId },
    create: { gymId, refreshedAt: NEVER },
    update: {},
  })
  const { count } = await prisma.gymSummaryCache.updateMany({
    where: { gymId, OR: [{ refreshStartedAt: null }, { refreshStartedAt: { lt: new Date(Date.now() - REFRESH_LEASE_MS) } }] },
    data:  { refreshStartedAt: new Date() },
  })
  return count === 1
}

async function refreshOne(gym) {
  const started = Date.now()
  if (!(await claim(gym.id))) return { gymId: gym.id, skipped: true }

  const live = (await liveDbSummary([gym.id]))[gym.id]
  const priceIds = (await prisma.member.findMany({
    where:    { gymId: gym.id, status: { in: ['ACTIVE', 'OVERDUE'] }, priceId: { not: null } },
    select:   { priceId: true },
    distinct: ['priceId'],
  })).map(m => m.priceId)

  const timings = {}
  const time = (label, fn) => { const t = Date.now(); return fn().finally(() => { timings[label] = Date.now() - t }) }
  const [stripeRes, seamRes] = await Promise.allSettled([
    time('stripe', () => withTimeout(readStripe(gym, priceIds), 'stripe')),
    time('seam',   () => withTimeout(readSeam(gym), 'seam')),
  ])

  // Recompute the estimate now that price amounts are cached
  const est = (await liveDbSummary([gym.id]))[gym.id].mrrEstimateCents

  const errors = []
  const data = { activeCount: live.activeCount, overdueCount: live.overdueCount }
  if (est != null) data.mrrEstimateCents = est
  if (stripeRes.status === 'fulfilled') Object.assign(data, stripeRes.value)
  else errors.push(`stripe: ${stripeRes.reason?.message ?? stripeRes.reason}`)
  if (seamRes.status === 'fulfilled') Object.assign(data, seamRes.value)
  else errors.push(`seam: ${seamRes.reason?.message ?? seamRes.reason}`)

  if (errors.length === 0) {
    data.refreshedAt      = new Date()
    data.refreshStartedAt = null
    data.lastError        = null
  } else {
    // Keep the previous value of anything that failed (not in `data`), keep
    // refreshedAt (asOf stays honest), and leave the claim set so the next
    // attempt waits out the lease instead of retrying on every page load.
    data.lastError = errors.join('; ').slice(0, 500)
  }
  await prisma.gymSummaryCache.update({ where: { gymId: gym.id }, data })
  console.log('[gymSummary] refreshed %s in %dms %j%s', gym.slug, Date.now() - started, timings, errors.length ? ` errors=${data.lastError}` : '')
  return { gymId: gym.id, slug: gym.slug, ms: Date.now() - started, timings, errors }
}

const GYM_SELECT = { id: true, slug: true, stripeSecretKey: true, accessProvider: true, seamApiKey: true, seamDeviceId: true }

/** Refresh the given gyms in parallel; one failure never affects another. */
export async function refreshGymSummaries(gymIds) {
  const gyms = await prisma.gym.findMany({ where: { id: { in: gymIds } }, select: GYM_SELECT })
  return Promise.all(gyms.map(gym => {
    if (inFlight.has(gym.id)) return inFlight.get(gym.id).then(r => ({ ...r, joined: true }))
    const p = refreshOne(gym)
      .catch(err => {
        console.error('[gymSummary] refresh %s failed', gym.slug, err)
        return prisma.gymSummaryCache.update({ where: { gymId: gym.id }, data: { lastError: String(err?.message ?? err).slice(0, 500) } })
          .catch(() => {})
          .then(() => ({ gymId: gym.id, slug: gym.slug, errors: [String(err?.message ?? err)] }))
      })
      .finally(() => inFlight.delete(gym.id))
    inFlight.set(gym.id, p)
    return p
  }))
}

/** True while this process is refreshing the gym. */
export const isRefreshing = gymId => inFlight.has(gymId)
