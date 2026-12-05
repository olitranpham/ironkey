import { NextResponse } from 'next/server'
import Stripe from 'stripe'
import prisma from '@/lib/prisma'
import { requirePermission } from '@/lib/permissions'
import { maskSecret } from '@/lib/redact'
import { writeAudit } from '@/lib/audit'
import { getOverdueState, overdueAuditMeta, formatAmount, OVERDUE_MESSAGE } from '@/lib/overdue'

/**
 * Given a billing period end (Unix timestamp) and the subscription object,
 * return a Unix timestamp representing the end of the following billing
 * period (one interval later). Called in a loop below to advance by full
 * billing periods — never a partial one — until reaching or passing the
 * 30-day cancellation notice minimum.
 */
function nextBillingPeriodEnd(currentPeriodEndSecs, sub) {
  const d         = new Date(currentPeriodEndSecs * 1000)
  const recurring = sub.items?.data?.[0]?.price?.recurring ?? {}
  const interval  = recurring.interval ?? 'month'
  const count     = recurring.interval_count ?? 1

  switch (interval) {
    case 'year':  d.setFullYear(d.getFullYear() + count); break
    case 'month': d.setMonth(d.getMonth() + count);       break
    case 'week':  d.setDate(d.getDate() + count * 7);     break
    case 'day':   d.setDate(d.getDate() + count);         break
    default:      d.setMonth(d.getMonth() + 1)
  }

  return Math.floor(d.getTime() / 1000)
}

export async function POST(request, { params }) {
  try {
    const { gymSlug } = await params
    const { ctx, errorResponse } = await requirePermission(request, gymSlug, 'members.cancel')
    if (errorResponse) return errorResponse
    const gymId        = ctx.gym.id
    const body         = await request.json()
    const { memberId } = body

    if (!memberId) return NextResponse.json({ error: 'memberId required' }, { status: 400 })

    const [existing, gym] = await Promise.all([
      prisma.member.findFirst({ where: { id: memberId, gymId } }),
      prisma.gym.findUnique({ where: { id: gymId }, select: { stripeSecretKey: true, cancellationNoticeDays: true } }),
    ])

    if (!existing) return NextResponse.json({ error: 'Member not found' }, { status: 404 })

    // ── Overdue: blocked unless OWNER/ADMIN explicitly overrides ──────────
    // The overdue page's "cancel for nonpayment" (body.nonpayment) is the
    // manual counterpart of the overdue-cancel cron — never blocked, always
    // audited with the overdue amount.
    const overdue = await getOverdueState(gym, existing)
    if (body.nonpayment === true) {
      writeAudit(ctx, 'member.cancel_nonpayment', 'Member', memberId, overdueAuditMeta(overdue))
    } else if (overdue.overdue) {
      const canOverride = ['OWNER', 'ADMIN'].includes(ctx.user?.role)
      if (!(body.override === true && canOverride)) {
        return NextResponse.json({
          error: OVERDUE_MESSAGE, overdue: true, canOverride,
          amountDue: overdue.amountDue, amountDueFmt: formatAmount(overdue.amountDue, overdue.currency),
        }, { status: 403 })
      }
      writeAudit(ctx, 'member.overdue_override', 'Member', memberId, { action: 'cancel', ...overdueAuditMeta(overdue) })
    }

    const subId     = existing.stripeSubscriptionId
    const stripeKey = gym?.stripeSecretKey

    console.log('[cancel] memberId:', memberId, '| subId:', subId, '| stripeKey set:', Boolean(stripeKey), '| key prefix:', maskSecret(stripeKey))

    let stripeWarning = null
    let effectiveAtSecs = null // when the cancellation actually takes effect, for cancelEffectiveDate

    if (subId && stripeKey) {
      try {
        const stripeClient = new Stripe(stripeKey, { apiVersion: '2024-06-20' })

        const sub              = await stripeClient.subscriptions.retrieve(subId)
        const nowSecs          = Math.floor(Date.now() / 1000)
        const noticeDays       = gym.cancellationNoticeDays ?? 30
        const noticeCutoff = nowSecs + noticeDays * 86400

        let stripeParams
        if (noticeDays === 0) {
          // No notice period (per-gym setting) — always cancel at the end of
          // the period already paid for; access stays until then.
          stripeParams   = { cancel_at_period_end: true }
          effectiveAtSecs = sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end
          console.log('[cancel] noticeDays 0 — using cancel_at_period_end:true | period_end:', effectiveAtSecs)
        } else if (sub.current_period_end >= noticeCutoff) {
          // Period end is already 30+ days out — cancel at natural period end
          stripeParams   = { cancel_at_period_end: true }
          effectiveAtSecs = sub.current_period_end
          console.log('[cancel] current_period_end >= 30d — using cancel_at_period_end:true | period_end:', sub.current_period_end)
        } else {
          const recurring   = sub.items?.data?.[0]?.price?.recurring ?? {}
          const isLongCycle = recurring.interval === 'month' || recurring.interval === 'year'

          if (isLongCycle) {
            // Monthly-or-longer billing (monthly, every 6 months, yearly) —
            // a single push is always enough since the period length is
            // already ~30 days or more. Looping here caused repeated date
            // arithmetic (setMonth/setFullYear) to drift off the
            // subscription's real billing anchor, landing cancel_at
            // slightly off Stripe's true period boundary and triggering a
            // prorated charge instead of a clean cancellation.
            const nextEnd = nextBillingPeriodEnd(sub.current_period_end, sub)
            stripeParams   = { cancel_at: nextEnd }
            effectiveAtSecs = nextEnd
            console.log('[cancel] current_period_end < 30d, long cycle — single push — using cancel_at:', nextEnd, '| current_period_end:', sub.current_period_end)
          } else {
            // Shorter-than-monthly billing (weekly, every 4 weeks/28 days) —
            // one period isn't always enough to clear the 30-day minimum
            // (e.g. a 28-day cycle ending today only reaches 28 days out),
            // so keep advancing full periods until it does.
            let nextEnd = sub.current_period_end
            let periodsAdvanced = 0
            while (nextEnd < noticeCutoff) {
              nextEnd = nextBillingPeriodEnd(nextEnd, sub)
              periodsAdvanced += 1
            }
            stripeParams   = { cancel_at: nextEnd }
            effectiveAtSecs = nextEnd
            console.log('[cancel] current_period_end < 30d, short cycle — advanced %d period(s) — using cancel_at:', periodsAdvanced, nextEnd, '| current_period_end:', sub.current_period_end)
          }
        }

        const result = await stripeClient.subscriptions.update(subId, stripeParams)
        console.log('[cancel] Stripe result — status:', result.status, '| cancel_at_period_end:', result.cancel_at_period_end, '| cancel_at:', result.cancel_at)
      } catch (stripeErr) {
        console.error('[cancel] Stripe error:', stripeErr.message)
        if (stripeErr.message?.includes('not created by your application')) {
          stripeWarning = 'stripe_dashboard_sub'
        }
      }
    } else {
      console.warn('[cancel] Skipping Stripe — subId:', subId, '| stripeKey present:', Boolean(stripeKey))
    }

    const now    = new Date()
    const member = await prisma.member.update({
      where: { id: memberId },
      data: {
        cancelScheduled:     true,
        cancelEffectiveDate: effectiveAtSecs ? new Date(effectiveAtSecs * 1000) : null,
        updatedAt:           now,
      },
    })

    await prisma.membershipEvent.create({ data: { memberId, gymId, type: 'cancellation_scheduled', date: now } })

    if (stripeWarning === 'stripe_dashboard_sub') {
      return NextResponse.json({
        member,
        ok:      false,
        error:   'stripe_dashboard_sub',
        message: 'This subscription was created outside of ironkey and cannot be canceled via the API. To cancel this member, cancel their subscription manually in the Stripe dashboard.',
      })
    }

    writeAudit(ctx, 'member.cancel', 'Member', memberId)
    return NextResponse.json({ member })
  } catch (error) {
    console.error('[cancel]', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
