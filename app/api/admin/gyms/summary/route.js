import { NextResponse } from 'next/server'
import prisma from '@/lib/prisma'
import { liveDbSummary, refreshGymSummaries, isRefreshing, STALE_AFTER_MS } from '@/lib/gymSummary'

export const dynamic = 'force-dynamic'

/**
 * GET /api/admin/gyms/summary  (superadmin — enforced by middleware for /api/admin/*)
 *
 * Per gym: live DB counts + MRR estimate, and the Stripe/Seam-derived numbers
 * from GymSummaryCache with their asOf. Gyms whose cache is older than 10 min
 * get a background refresh (lib/gymSummary guards one per gym) — the response
 * never waits on Stripe or Seam.
 */
export async function GET() {
  try {
    const gyms   = await prisma.gym.findMany({ select: { id: true } })
    const gymIds = gyms.map(g => g.id)
    const [live, cached] = await Promise.all([
      liveDbSummary(gymIds),
      prisma.gymSummaryCache.findMany({ where: { gymId: { in: gymIds } } }),
    ])
    const cacheBy = Object.fromEntries(cached.map(c => [c.gymId, c]))

    const now   = Date.now()
    const stale = gymIds.filter(id => {
      const c = cacheBy[id]
      return !c || now - c.refreshedAt.getTime() > STALE_AFTER_MS
    })
    if (stale.length > 0) {
      // Fire and forget — errors are recorded per gym in lastError
      refreshGymSummaries(stale).catch(err => console.error('[admin/gyms/summary] background refresh', err))
    }

    const summaries = gymIds.map(id => {
      const c = cacheBy[id]
      const l = live[id]
      const everRefreshed = c && c.refreshedAt.getTime() > 0
      const useLiveEstimate = l.mrrEstimateCents != null
      return {
        gymId:            id,
        activeCount:      l.activeCount,
        overdueCount:     l.overdueCount,
        // Cached snapshot only if Stripe was actually read (prices known);
        // otherwise the column's default 0 would masquerade as a real number
        mrrEstimateCents: useLiveEstimate ? l.mrrEstimateCents : (everRefreshed && c.mrrExactCents != null ? c.mrrEstimateCents : null),
        mrrExactCents:    c?.mrrExactCents   ?? null,
        foreignSubCount:  c?.foreignSubCount ?? null,
        seamStuckCount:   c?.seamStuckCount  ?? null,
        asOf:             everRefreshed ? c.refreshedAt.toISOString() : null,
        lastError:        c?.lastError ?? null,
        refreshing:       stale.includes(id) || isRefreshing(id),
      }
    })

    return NextResponse.json({ summaries, staleAfterMs: STALE_AFTER_MS })
  } catch (error) {
    console.error('[admin/gyms/summary GET]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
