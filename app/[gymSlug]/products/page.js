'use client'

import { useState, useEffect, useCallback } from 'react'
import { useParams } from 'next/navigation'
import { Plus, Trash2, Pencil, ChevronRight } from 'lucide-react'

// ── Constants ─────────────────────────────────────────────────────────────────

const MEMBERSHIP_INTERVALS = [
  { value: 'week:1',  label: 'weekly',         interval: 'week',  intervalCount: 1 },
  { value: 'week:2',  label: 'every 2 weeks',  interval: 'week',  intervalCount: 2 },
  { value: 'week:4',  label: 'every 4 weeks',  interval: 'week',  intervalCount: 4 },
  { value: 'month:1', label: 'monthly',        interval: 'month', intervalCount: 1 },
  { value: 'month:6', label: 'every 6 months', interval: 'month', intervalCount: 6 },
  { value: 'year:1',  label: 'yearly',         interval: 'year',  intervalCount: 1 },
]

// ── Helpers ───────────────────────────────────────────────────────────────────

// "week:2" → { interval: 'week', intervalCount: 2 }; null if malformed
function parseIntervalKey(key) {
  const [interval, count] = String(key ?? '').split(':')
  const intervalCount = parseInt(count, 10)
  if (!['day', 'week', 'month', 'year'].includes(interval) || !(intervalCount >= 1)) return null
  return { value: key, label: `every ${intervalCount} ${interval}${intervalCount > 1 ? 's' : ''}`, interval, intervalCount }
}

function fmt(n) {
  if (n == null) return ''
  return Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
}

// Display-only — adds spaces around the slash in Oasis PT price nicknames
// ("1 session/week" → "1 session / week") without touching the stored value.
function displayLabel(label) {
  if (!label) return label
  return label.replace(/(\d+\s*sessions?)\s*\/\s*week/i, '$1 / week')
}

// Display-only — lowercases Hydra's "Coaching/Programs" product name (and its
// "(NON-MEMBERS)" variant) without touching the stored Stripe product name.
function displayProductName(gymSlug, name) {
  if (gymSlug === 'hydra-athletic-co' && /^coaching\/programs/i.test(name)) return name.toLowerCase()
  return name
}

function token() {
  return localStorage.getItem('ik_token')
}

function fmtCouponDate(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function fmtCouponDuration(c) {
  if (c.duration === 'repeating') return `${c.durationInMonths} month${c.durationInMonths === 1 ? '' : 's'}`
  if (c.duration === 'forever')   return 'forever'
  return 'once'
}

// ── Toggle ────────────────────────────────────────────────────────────────────

function Toggle({ on, onClick, disabled }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={on ? 'active, click to deactivate' : 'inactive, click to activate'}
      className={`w-8 h-4 rounded-full transition-colors relative shrink-0 disabled:opacity-40 ${on ? 'bg-emerald-500' : 'bg-neutral-700'}`}
    >
      <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${on ? 'left-4' : 'left-0.5'}`} />
    </button>
  )
}

// ── Add / Edit Membership Plan Modal ─────────────────────────────────────────

function AddPlanModal({ initial, onSave, onClose, saving }) {
  const isEdit = Boolean(initial)
  const [name,         setName]         = useState(initial?.name ?? '')
  const [price,        setPrice]        = useState(initial ? String(initial.amount) : '')
  const [intervalKey,  setIntervalKey]  = useState(initial?.intervalKey ?? MEMBERSHIP_INTERVALS[2].value)  // monthly default
  const [err,          setErr]          = useState(null)

  function save() {
    if (!name.trim())               { setErr('name is required'); return }
    if (!price || Number(price) <= 0) { setErr('enter a valid price'); return }
    // An intervalKey missing from MEMBERSHIP_INTERVALS (a price created in
    // Stripe directly) falls back to the plan's own interval rather than throwing.
    const opt = MEMBERSHIP_INTERVALS.find(o => o.value === intervalKey) ?? parseIntervalKey(intervalKey)
    if (!opt) { setErr('choose a billing interval'); return }
    setErr(null)
    if (isEdit) {
      const priceChanged = Number(price) !== initial.amount || intervalKey !== initial.intervalKey
      onSave({
        productId:     initial.id,
        name:          name.trim(),
        amount:        parseFloat(price),
        interval:      opt.interval,
        intervalCount: opt.intervalCount,
        priceChanged,
        oldPriceId:    initial.priceId,
        priceLabel:    initial.priceLabel,
      })
    } else {
      onSave({
        kind: 'membership',
        name: name.trim(),
        price: parseFloat(price),
        interval: opt.interval,
        intervalCount: opt.intervalCount,
      })
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div className="relative bg-[#1c1c1c] border border-neutral-800 rounded-xl w-full max-w-sm p-6 shadow-2xl flex flex-col gap-4">
        <p className="text-sm font-semibold text-white">{isEdit ? 'edit plan' : 'add plan'}</p>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">name</label>
          <input
            type="text" placeholder="e.g. General Membership"
            value={name} onChange={e => setName(e.target.value)}
            className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">price</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 text-xs">$</span>
            <input
              type="number" min="0" step="0.01" placeholder="0.00"
              value={price} onChange={e => setPrice(e.target.value)}
              className="w-full bg-neutral-900 border border-neutral-700 rounded-lg pl-6 pr-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">billing interval</label>
          <select
            value={intervalKey} onChange={e => setIntervalKey(e.target.value)}
            className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-neutral-500"
          >
            {MEMBERSHIP_INTERVALS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            {/* the plan's own interval, when it isn't one of the standard options */}
            {isEdit && !MEMBERSHIP_INTERVALS.some(o => o.value === initial.intervalKey) && parseIntervalKey(initial.intervalKey) && (
              <option value={initial.intervalKey}>{parseIntervalKey(initial.intervalKey).label}</option>
            )}
          </select>
        </div>

        {err && <p className="text-xs text-rose-400">{err}</p>}

        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 py-2 rounded-lg text-xs font-medium text-neutral-400 border border-neutral-700 hover:text-white hover:border-neutral-600 transition-colors">
            cancel
          </button>
          <button onClick={save} disabled={saving} className="flex-1 py-2 rounded-lg text-xs font-medium bg-white/10 text-white hover:bg-white/15 disabled:opacity-40 transition-colors">
            {saving ? 'saving…' : isEdit ? 'save changes' : 'add plan'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Add / Edit Guest Pass Type Modal ──────────────────────────────────────────

function AddGuestPassModal({ initial, onSave, onClose, saving }) {
  const isEdit = Boolean(initial)
  const [name,   setName]   = useState(initial?.name ?? '')
  const [price,  setPrice]  = useState(initial ? String(initial.amount) : '')
  const [passes, setPasses] = useState(initial ? String(initial.passes) : '1')
  const [err,    setErr]    = useState(null)

  function save() {
    if (!name.trim())                  { setErr('name is required'); return }
    if (!price || Number(price) <= 0)  { setErr('enter a valid price'); return }
    if (!passes || Number(passes) < 1) { setErr('enter a valid number of passes'); return }
    setErr(null)
    if (isEdit) {
      const priceChanged = Number(price) !== initial.amount
      onSave({
        productId:  initial.id,
        name:       name.trim(),
        amount:     parseFloat(price),
        passes:     parseInt(passes, 10),
        priceChanged,
        oldPriceId: initial.priceId,
      })
    } else {
      onSave({
        kind: 'guestPass',
        name: name.trim(),
        price: parseFloat(price),
        passes: parseInt(passes, 10),
      })
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div className="relative bg-[#1c1c1c] border border-neutral-800 rounded-xl w-full max-w-sm p-6 shadow-2xl flex flex-col gap-4">
        <p className="text-sm font-semibold text-white">{isEdit ? 'edit guest pass type' : 'add guest pass type'}</p>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">name</label>
          <input
            type="text" placeholder="e.g. 5-Pack Day Pass"
            value={name} onChange={e => setName(e.target.value)}
            className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">price</label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 text-xs">$</span>
            <input
              type="number" min="0" step="0.01" placeholder="0.00"
              value={price} onChange={e => setPrice(e.target.value)}
              className="w-full bg-neutral-900 border border-neutral-700 rounded-lg pl-6 pr-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500"
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">number of passes</label>
          <input
            type="number" min="1" step="1"
            value={passes} onChange={e => setPasses(e.target.value)}
            className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-neutral-500"
          />
        </div>

        {err && <p className="text-xs text-rose-400">{err}</p>}

        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 py-2 rounded-lg text-xs font-medium text-neutral-400 border border-neutral-700 hover:text-white hover:border-neutral-600 transition-colors">
            cancel
          </button>
          <button onClick={save} disabled={saving} className="flex-1 py-2 rounded-lg text-xs font-medium bg-white/10 text-white hover:bg-white/15 disabled:opacity-40 transition-colors">
            {saving ? 'saving…' : isEdit ? 'save changes' : 'add guest pass type'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Add Coupon Modal ──────────────────────────────────────────────────────────

function AddCouponModal({ productSections, onSave, onClose, saving }) {
  const [code,             setCode]             = useState('')
  const [discountType,     setDiscountType]     = useState('percent')
  const [value,            setValue]            = useState('')
  const [duration,         setDuration]         = useState('once')
  const [durationInMonths, setDurationInMonths] = useState('')
  const [restrictedIds,    setRestrictedIds]    = useState([])
  const [expiresAt,        setExpiresAt]        = useState('')
  const [maxRedemptions,   setMaxRedemptions]   = useState('')
  const [oncePerCustomer,  setOncePerCustomer]  = useState(false)
  const [err,              setErr]              = useState(null)

  function toggleProduct(id) {
    setRestrictedIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id])
  }

  function save() {
    if (!code.trim())                 { setErr('code is required'); return }
    if (!value || Number(value) <= 0) { setErr('enter a valid value'); return }
    if (discountType === 'percent' && Number(value) > 100) { setErr('percent cannot exceed 100'); return }
    if (duration === 'repeating' && (!durationInMonths || Number(durationInMonths) < 1)) { setErr('enter a valid number of months'); return }
    setErr(null)
    onSave({
      code:                 code.trim(),
      discountType,
      // amount is sent in cents (API contract), converted from the dollar
      // amount typed here — same convention as prices elsewhere on this page.
      value:                discountType === 'amount' ? Math.round(Number(value) * 100) : Number(value),
      duration,
      durationInMonths:     duration === 'repeating' ? parseInt(durationInMonths, 10) : undefined,
      restrictedProductIds: restrictedIds.length > 0 ? restrictedIds : undefined,
      expiresAt:            expiresAt || undefined,
      maxRedemptions:       maxRedemptions ? parseInt(maxRedemptions, 10) : undefined,
      oncePerCustomer,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div className="relative bg-[#1c1c1c] border border-neutral-800 rounded-xl w-full max-w-sm p-6 shadow-2xl flex flex-col gap-4 max-h-[85vh] overflow-y-auto">
        <p className="text-sm font-semibold text-white">add coupon</p>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">code</label>
          <input
            type="text" placeholder="e.g. SUMMER25"
            value={code} onChange={e => setCode(e.target.value)}
            className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">discount type</label>
          <div className="flex gap-1.5">
            {['percent', 'amount'].map(t => (
              <button
                key={t}
                onClick={() => setDiscountType(t)}
                className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${discountType === t ? 'bg-white/15 text-white' : 'bg-neutral-900 border border-neutral-700 text-neutral-500 hover:text-white'}`}
              >
                {t === 'percent' ? '% off' : '$ off'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">{discountType === 'percent' ? 'percent off' : 'amount off'}</label>
          <div className="relative">
            {discountType === 'amount' && (
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 text-xs">$</span>
            )}
            <input
              type="number" min="0" step={discountType === 'percent' ? '1' : '0.01'} max={discountType === 'percent' ? '100' : undefined}
              placeholder={discountType === 'percent' ? '25' : '10.00'}
              value={value} onChange={e => setValue(e.target.value)}
              className={`w-full bg-neutral-900 border border-neutral-700 rounded-lg ${discountType === 'amount' ? 'pl-6' : 'pl-3'} pr-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500`}
            />
            {discountType === 'percent' && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 text-xs">%</span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">duration</label>
          <div className="flex gap-1.5">
            {['once', 'repeating'].map(d => (
              <button
                key={d}
                onClick={() => setDuration(d)}
                className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${duration === d ? 'bg-white/15 text-white' : 'bg-neutral-900 border border-neutral-700 text-neutral-500 hover:text-white'}`}
              >
                {d === 'once' ? 'once' : 'repeating'}
              </button>
            ))}
          </div>
        </div>

        {duration === 'repeating' && (
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] text-neutral-500">number of months</label>
            <input
              type="number" min="1" step="1" placeholder="3"
              value={durationInMonths} onChange={e => setDurationInMonths(e.target.value)}
              className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500"
            />
          </div>
        )}

        {productSections.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <label className="text-[11px] text-neutral-500">restrict to products (optional, leave blank for all)</label>
            <div className="max-h-48 overflow-y-auto flex flex-col gap-2 bg-neutral-900 border border-neutral-700 rounded-lg p-2">
              {productSections.map(s => (
                <div key={s.label} className="flex flex-col gap-1">
                  <p className="text-[10px] uppercase tracking-wider text-neutral-600 px-1">{s.label}</p>
                  {s.products.map(p => (
                    <label key={p.id} className="flex items-center gap-2 text-xs text-neutral-300 px-1 py-0.5 cursor-pointer hover:text-white">
                      <input
                        type="checkbox"
                        checked={restrictedIds.includes(p.id)}
                        onChange={() => toggleProduct(p.id)}
                        className="accent-white"
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">expiration date (optional)</label>
          <input
            type="date"
            value={expiresAt} onChange={e => setExpiresAt(e.target.value)}
            className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-neutral-500 [color-scheme:dark]"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-[11px] text-neutral-500">max redemptions (optional)</label>
          <input
            type="number" min="1" step="1" placeholder="unlimited"
            value={maxRedemptions} onChange={e => setMaxRedemptions(e.target.value)}
            className="bg-neutral-900 border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500"
          />
        </div>

        <label className="flex items-start gap-2 text-xs text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            checked={oncePerCustomer}
            onChange={e => setOncePerCustomer(e.target.checked)}
            className="accent-white mt-0.5"
          />
          <span>
            once per customer
            <span className="block text-[11px] text-neutral-500">each email can use this code one time at checkout</span>
          </span>
        </label>

        {err && <p className="text-xs text-rose-400">{err}</p>}

        <div className="flex gap-2 pt-1">
          <button onClick={onClose} className="flex-1 py-2 rounded-lg text-xs font-medium text-neutral-400 border border-neutral-700 hover:text-white hover:border-neutral-600 transition-colors">
            cancel
          </button>
          <button onClick={save} disabled={saving} className="flex-1 py-2 rounded-lg text-xs font-medium bg-white/10 text-white hover:bg-white/15 disabled:opacity-40 transition-colors">
            {saving ? 'saving…' : 'add coupon'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Guest pass "number of passes" inline editor ──────────────────────────────

function PassesEditor({ product, onSave }) {
  const [value,   setValue]   = useState(String(product.passes))
  const [saving,  setSaving]  = useState(false)
  const dirty = Number(value) !== product.passes

  async function save() {
    if (!value || Number(value) < 1) return
    setSaving(true)
    await onSave(product.id, parseInt(value, 10))
    setSaving(false)
  }

  return (
    <div className="flex items-center gap-1.5">
      <input
        type="number" min="1" step="1"
        value={value} onChange={e => setValue(e.target.value)}
        className="w-14 bg-neutral-900 border border-neutral-700 rounded-lg px-2 py-1 text-xs text-white text-center focus:outline-none focus:border-neutral-500"
      />
      {dirty && (
        <button
          onClick={save} disabled={saving}
          className="text-[10px] px-2 py-1 rounded bg-white/10 text-white hover:bg-white/20 disabled:opacity-40 transition-colors"
        >
          {saving ? '…' : 'save'}
        </button>
      )}
    </div>
  )
}

// ── Layout: collapsible sections + single-line rows ──────────────────────────

const SECTION_DEFAULTS = { plans: true, passes: false, coupons: false }

// Open/closed per section, remembered per gym. Read after mount (never during
// render) so the server and first client render agree.
function useSectionState(gymSlug) {
  const [open, setOpen] = useState(SECTION_DEFAULTS)
  const [storageKey, setStorageKey] = useState(null)

  useEffect(() => {
    let gymKey = gymSlug
    try {
      const gym = JSON.parse(localStorage.getItem('ik_gym') || '{}')
      if (gym.slug === gymSlug && gym.id) gymKey = gym.id
    } catch {}
    const key = `ik_products_sections:${gymKey}`
    setStorageKey(key)
    try {
      const saved = JSON.parse(localStorage.getItem(key) || 'null')
      if (saved && typeof saved === 'object') setOpen({ ...SECTION_DEFAULTS, ...saved })
    } catch {}
  }, [gymSlug])

  const toggle = useCallback(id => {
    setOpen(prev => {
      const next = { ...prev, [id]: !prev[id] }
      try { if (storageKey) localStorage.setItem(storageKey, JSON.stringify(next)) } catch {}
      return next
    })
  }, [storageKey])

  return [open, toggle]
}

// Height + opacity expand/collapse (grid-rows 0fr ↔ 1fr). `invisible` once
// closed keeps collapsed controls out of the tab order.
function Collapse({ open, children }) {
  return (
    <div
      className={`grid transition-[grid-template-rows,opacity,visibility] duration-200 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr] opacity-100 visible' : 'grid-rows-[0fr] opacity-0 invisible'}`}
    >
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}

function Chevron({ open, size = 14 }) {
  return (
    <ChevronRight
      size={size}
      className={`shrink-0 text-neutral-500 transition-transform duration-200 motion-reduce:transition-none ${open ? 'rotate-90' : ''}`}
    />
  )
}

function Section({ title, count, open, onToggle, addLabel, onAdd, children }) {
  return (
    <section className="bg-white/[0.03] border border-white/5 rounded-xl overflow-hidden shrink-0">
      <div
        onClick={onToggle}
        className="px-4 md:px-5 py-3.5 flex items-center gap-3 cursor-pointer select-none hover:bg-white/[0.02] transition-colors"
      >
        <button type="button" aria-expanded={open} className="flex items-center gap-2.5 flex-1 min-w-0 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-neutral-500 rounded">
          <Chevron open={open} />
          <span className="text-sm font-semibold text-white truncate">{title}</span>
          {count != null && (
            <span className="shrink-0 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-neutral-400 tabular-nums">{count}</span>
          )}
        </button>
        <button
          type="button"
          onClick={e => { e.stopPropagation(); onAdd() }}
          className="shrink-0 flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1.5 text-xs text-neutral-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          <Plus size={11} />
          {addLabel}
        </button>
      </div>
      <Collapse open={open}>
        <div className="border-t border-neutral-800">{children}</div>
      </Collapse>
    </section>
  )
}

// Column templates (md and up). Below md, rows wrap into a 2-line card:
// line 1 = name + actions, line 2 = the remaining cells.
const COLS = {
  plans:   'md:grid-cols-[minmax(0,1fr)_96px_104px_112px]',
  passes:  'md:grid-cols-[minmax(0,1fr)_96px_128px_112px]',
  coupons: 'md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_96px_88px_minmax(0,1fr)_44px]',
}

function ColumnLabels({ cols, labels }) {
  return (
    <div className={`hidden md:grid ${cols} gap-x-4 px-5 py-2 border-b border-neutral-800/70 text-[10px] uppercase tracking-wider text-neutral-600`}>
      {labels.map((l, i) => <span key={i} className={`truncate ${i === labels.length - 1 ? 'text-right' : ''}`}>{l}</span>)}
    </div>
  )
}

// name = first cell; meta = middle cells; actions = last cell
function Row({ cols, name, meta, actions, striped, dim, indent = false, onClick, className = '' }) {
  return (
    <div
      onClick={onClick}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 md:grid ${cols} md:gap-x-4 md:min-h-[45px] px-4 md:px-5 py-2.5 hover:bg-white/5 transition-colors ${striped ? 'bg-white/[0.02]' : ''} ${className}`}
    >
      <div className={`order-1 md:order-none md:col-start-1 md:row-start-1 flex-1 min-w-0 ${indent ? 'pl-6' : ''} ${dim ? 'opacity-50' : ''}`}>{name}</div>
      <div className="order-2 md:order-none shrink-0 md:col-start-[-2] md:row-start-1 flex items-center justify-end gap-2">{actions}</div>
      <div className="order-3 basis-full h-0 md:hidden" />
      {meta.map((m, i) => (
        <div key={i} className={`order-4 md:order-none min-w-0 md:row-start-1 ${indent && i === 0 ? 'pl-6 md:pl-0' : ''} ${dim ? 'opacity-50' : ''}`} style={{ gridColumnStart: i + 2 }}>{m}</div>
      ))}
    </div>
  )
}

// Single-line truncating cell text, full value in the title attribute
function Cell({ children, title, className = '' }) {
  return <span title={title ?? (typeof children === 'string' ? children : undefined)} className={`block truncate whitespace-nowrap ${className}`}>{children}</span>
}

function IconButton({ onClick, title, danger = false, disabled = false, children }) {
  return (
    <button
      type="button"
      onClick={e => { e.stopPropagation(); onClick() }}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={`shrink-0 p-1.5 rounded-md text-neutral-600 disabled:opacity-40 transition-colors ${danger ? 'hover:text-rose-400 hover:bg-rose-500/10' : 'hover:text-white hover:bg-white/10'}`}
    >
      {children}
    </button>
  )
}

function SkeletonRows({ n = 3 }) {
  return Array.from({ length: n }).map((_, i) => (
    <div key={i} className={`flex items-center gap-4 px-5 py-3 ${i % 2 === 0 ? 'bg-white/[0.02]' : ''}`}>
      <div className="h-3 w-40 bg-neutral-800 animate-pulse rounded" />
      <div className="h-3 w-16 bg-neutral-800 animate-pulse rounded" />
      <div className="h-3 w-16 bg-neutral-800 animate-pulse rounded" />
    </div>
  ))
}

function EmptyRow({ children }) {
  return <p className="px-5 py-10 text-center text-sm text-neutral-600">{children}</p>
}

// Plans that share a Stripe product (several prices) collapse under one
// parent row; single-price products render as a plain row. Order follows the
// API's own order, by first appearance.
function groupPlans(plans) {
  const groups = new Map()
  for (const p of plans) {
    if (!groups.has(p.id)) groups.set(p.id, [])
    groups.get(p.id).push(p)
  }
  return [...groups.values()]
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function ProductsPage() {
  const { gymSlug } = useParams()

  const [membershipPlans, setMembershipPlans] = useState([])
  const [guestPasses,     setGuestPasses]      = useState([])
  const [concessions,     setConcessions]      = useState([])
  const [loading,         setLoading]          = useState(true)
  const [err,             setErr]              = useState(null)
  const [addPlanOpen,     setAddPlanOpen]      = useState(false)
  const [addPassOpen,     setAddPassOpen]      = useState(false)
  const [editPlan,        setEditPlan]         = useState(null)
  const [editPass,        setEditPass]         = useState(null)
  const [saving,          setSaving]           = useState(false)
  const [togglingId,      setTogglingId]       = useState(null)
  const [deletingId,      setDeletingId]       = useState(null)

  const [coupons,         setCoupons]         = useState([])
  const [couponsLoading,  setCouponsLoading]  = useState(true)
  const [couponsErr,      setCouponsErr]      = useState(null)
  const [addCouponOpen,   setAddCouponOpen]   = useState(false)
  const [couponSaving,    setCouponSaving]    = useState(false)
  const [deactivatingId,  setDeactivatingId]  = useState(null)

  const load = useCallback(async () => {
    setLoading(true); setErr(null)
    try {
      const res  = await fetch(`/api/${gymSlug}/stripe/products`, { headers: { Authorization: `Bearer ${token()}` } })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? res.status)
      setMembershipPlans(json.membershipPlans ?? [])
      setGuestPasses(json.guestPasses ?? [])
      setConcessions(json.concessions ?? [])
    } catch (e) {
      setErr(e.message)
    } finally {
      setLoading(false)
    }
  }, [gymSlug])

  useEffect(() => { load() }, [load])

  const loadCoupons = useCallback(async () => {
    setCouponsLoading(true); setCouponsErr(null)
    try {
      const res  = await fetch(`/api/${gymSlug}/stripe/coupons`, { headers: { Authorization: `Bearer ${token()}` } })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? res.status)
      setCoupons(json.coupons ?? [])
    } catch (e) {
      setCouponsErr(e.message)
    } finally {
      setCouponsLoading(false)
    }
  }, [gymSlug])

  useEffect(() => { loadCoupons() }, [loadCoupons])

  async function createCoupon(data) {
    setCouponSaving(true)
    try {
      const res  = await fetch(`/api/${gymSlug}/stripe/coupons`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body:    JSON.stringify(data),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? res.status)
      await loadCoupons()
      setAddCouponOpen(false)
    } catch (e) {
      alert(e.message)
    } finally {
      setCouponSaving(false)
    }
  }

  async function deactivateCoupon(promotionCodeId) {
    if (!confirm('Deactivate this coupon? It will stop working immediately.')) return
    setDeactivatingId(promotionCodeId)
    try {
      const res = await fetch(`/api/${gymSlug}/stripe/coupons/${promotionCodeId}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body:    JSON.stringify({ active: false }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? res.status)
      setCoupons(prev => prev.map(c => c.id === promotionCodeId ? { ...c, active: false } : c))
    } catch (e) {
      alert(e.message)
    } finally {
      setDeactivatingId(null)
    }
  }

  // Restrictable products for the coupon form, in sections — active
  // membership plans, guest passes and concession products, each deduped by
  // product id (a plan can have several price rows, e.g. PT tiers, but a
  // coupon restriction is a per-product setting). A product appears in only
  // the first section it matches.
  const productSections = (() => {
    const seen = new Set()
    const section = list => {
      const map = new Map()
      for (const p of list) {
        if (p.active && !seen.has(p.id) && !map.has(p.id)) map.set(p.id, { id: p.id, name: p.name })
      }
      for (const id of map.keys()) seen.add(id)
      return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
    }
    return [
      { label: 'memberships',  products: section(membershipPlans) },
      { label: 'guest passes', products: section(guestPasses) },
      { label: 'concessions & merch', products: section(concessions) },
    ].filter(s => s.products.length > 0)
  })()

  async function createProduct(data) {
    setSaving(true)
    try {
      const res  = await fetch(`/api/${gymSlug}/stripe/products`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body:    JSON.stringify(data),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error ?? res.status)
      if (data.kind === 'membership') {
        setMembershipPlans(prev => [...prev, json.product].sort((a, b) => a.name.localeCompare(b.name)))
        setAddPlanOpen(false)
      } else {
        setGuestPasses(prev => [...prev, json.product].sort((a, b) => a.name.localeCompare(b.name)))
        setAddPassOpen(false)
      }
    } catch (e) {
      alert(e.message)
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive(kind, product, nextActive) {
    // Scoped to this one price — a product can have several prices (e.g.
    // Oasis's "Personal Training" product has 6 tiers), so toggling must
    // never touch the shared product or it'd flip every sibling at once.
    setTogglingId(product.priceId)
    try {
      const res = await fetch(`/api/${gymSlug}/stripe/products/${product.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body:    JSON.stringify({ priceId: product.priceId, active: nextActive }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? res.status)
      // Disabling keeps the row visible (grayed out, re-enable available) —
      // only a permanent delete removes it from the list.
      const update = list => list.map(p => p.priceId === product.priceId ? { ...p, active: nextActive } : p)
      if (kind === 'membership') setMembershipPlans(update)
      else                       setGuestPasses(update)
    } catch (e) {
      alert(e.message)
    } finally {
      setTogglingId(null)
    }
  }

  async function deletePrice(kind, product) {
    // A product can have multiple active prices (e.g. Triumph's PT tiers) —
    // delete only archives this specific price, leaving sibling prices (and
    // the product's active/inactive state) untouched.
    const label = product.priceLabel ? `${product.name} (${product.priceLabel})` : product.name
    if (!confirm(`Permanently remove "${label}"? This can't be undone.`)) return
    setDeletingId(product.priceId)
    try {
      const res = await fetch(`/api/${gymSlug}/stripe/products/${product.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body:    JSON.stringify({ archivePriceId: product.priceId }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? res.status)
      if (kind === 'membership') setMembershipPlans(prev => prev.filter(p => p.priceId !== product.priceId))
      else                       setGuestPasses(prev => prev.filter(p => p.priceId !== product.priceId))
    } catch (e) {
      alert(e.message)
    } finally {
      setDeletingId(null)
    }
  }

  async function savePasses(productId, passes) {
    try {
      const res = await fetch(`/api/${gymSlug}/stripe/products/${productId}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body:    JSON.stringify({ passes }),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? res.status)
      setGuestPasses(prev => prev.map(p => p.id === productId ? { ...p, passes } : p))
    } catch (e) {
      alert(e.message)
    }
  }

  async function saveEditedPlan(data) {
    setSaving(true)
    try {
      const body = { name: data.name }
      if (data.priceChanged) {
        body.priceUpdate = {
          oldPriceId: data.oldPriceId,
          amount:     data.amount,
          nickname:   data.priceLabel,
          recurring:  { interval: data.interval, intervalCount: data.intervalCount },
        }
      }
      const res = await fetch(`/api/${gymSlug}/stripe/products/${data.productId}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body:    JSON.stringify(body),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? res.status)
      // A price change replaces the row's priceId — simplest to just refetch.
      await load()
      setEditPlan(null)
    } catch (e) {
      alert(e.message)
    } finally {
      setSaving(false)
    }
  }

  async function saveEditedGuestPass(data) {
    setSaving(true)
    try {
      const body = { name: data.name, passes: data.passes }
      if (data.priceChanged) {
        body.priceUpdate = { oldPriceId: data.oldPriceId, amount: data.amount, nickname: null, recurring: null }
      }
      const res = await fetch(`/api/${gymSlug}/stripe/products/${data.productId}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token()}` },
        body:    JSON.stringify(body),
      })
      if (!res.ok) throw new Error((await res.json()).error ?? res.status)
      await load()
      setEditPass(null)
    } catch (e) {
      alert(e.message)
    } finally {
      setSaving(false)
    }
  }

  // ── Layout state + row renderers (UI only; handlers above are unchanged) ──
  const [sectionOpen, toggleSection] = useSectionState(gymSlug)
  const [openGroups, setOpenGroups]  = useState(() => new Set())
  const [inactiveCouponsOpen, setInactiveCouponsOpen] = useState(false)
  const toggleGroup = id => setOpenGroups(prev => {
    const next = new Set(prev)
    next.has(id) ? next.delete(id) : next.add(id)
    return next
  })

  function renderPlanRow(p, { striped, child = false }) {
    // A child row inside a product group leads with its tier label
    const name     = displayProductName(gymSlug, p.name)
    const primary  = child ? (p.priceLabel ? displayLabel(p.priceLabel) : name) : name
    const subtitle = child ? null : (p.priceLabel ? displayLabel(p.priceLabel) : null)
    return (
      <Row
        key={p.priceId}
        cols={COLS.plans}
        striped={striped}
        dim={!p.active}
        indent={child}
        name={
          <div className="flex items-baseline gap-2 min-w-0">
            <span className={`truncate ${child ? 'text-xs text-neutral-200' : 'text-sm text-white'}`} title={primary}>{primary}</span>
            {subtitle && <span className="text-[11px] text-neutral-500 truncate" title={subtitle}>{subtitle}</span>}
            {!p.active && <span className="shrink-0 text-[10px] text-neutral-500">inactive</span>}
          </div>
        }
        meta={[
          <Cell key="p" className="text-xs text-neutral-300 tabular-nums">{fmt(p.amount)}</Cell>,
          <Cell key="i" className="text-xs text-neutral-500">{p.interval ?? 'one-time'}</Cell>,
        ]}
        actions={<>
          <Toggle on={p.active} disabled={togglingId === p.priceId} onClick={() => toggleActive('membership', p, !p.active)} />
          <IconButton title="edit" onClick={() => setEditPlan(p)}><Pencil size={13} /></IconButton>
          <IconButton title="delete permanently" danger disabled={deletingId === p.priceId} onClick={() => deletePrice('membership', p)}><Trash2 size={13} /></IconButton>
        </>}
      />
    )
  }

  function renderCouponRow(c, striped) {
    const notes = [
      c.oncePerCustomer && 'once per customer',
      c.expiresAt && `expires ${fmtCouponDate(c.expiresAt).toLowerCase()}`,
      `${c.timesRedeemed}${c.maxRedemptions ? ` / ${c.maxRedemptions}` : ''} used`,
    ].filter(Boolean).join(' · ')
    const appliesTo = c.restrictedProducts.length > 0 ? c.restrictedProducts.join(', ') : 'all products'
    return (
      <Row
        key={c.id}
        cols={COLS.coupons}
        striped={striped}
        dim={!c.active}
        name={
          <div className="flex items-baseline gap-2 min-w-0">
            <span className="text-sm text-white font-mono truncate" title={c.code}>{c.code}</span>
            {!c.active && <span className="shrink-0 text-[10px] text-neutral-500">inactive</span>}
          </div>
        }
        meta={[
          <Cell key="n" className="text-xs text-neutral-500">{notes}</Cell>,
          <Cell key="d" className="text-xs text-neutral-300">{c.discount}</Cell>,
          <Cell key="u" className="text-xs text-neutral-500">{fmtCouponDuration(c)}</Cell>,
          <Cell key="a" className="text-xs text-neutral-500">{appliesTo}</Cell>,
        ]}
        actions={c.active ? (
          <IconButton title="deactivate" danger disabled={deactivatingId === c.id} onClick={() => deactivateCoupon(c.id)}><Trash2 size={13} /></IconButton>
        ) : null}
      />
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">

      {/* Top bar */}
      <header className="h-14 shrink-0 bg-[#1c1c1c] border-b border-neutral-800 flex items-center px-6">
        <h1 className="text-sm font-semibold text-white">products</h1>
      </header>

      <main className="flex-1 min-h-0 overflow-y-auto p-4 md:p-5 flex flex-col gap-3">
        {err ? (
          <div className="flex flex-col items-center justify-center h-48 gap-3">
            <p className="text-sm text-rose-400">{err}</p>
            <button onClick={load} className="text-xs text-neutral-400 border border-neutral-700 rounded-lg px-3 py-1.5 hover:text-white transition-colors">retry</button>
          </div>
        ) : (
          <>
            {/* ── Membership Plans ─────────────────────────────────────────── */}
            <Section
              title="membership plans"
              count={loading ? null : membershipPlans.length}
              open={sectionOpen.plans}
              onToggle={() => toggleSection('plans')}
              addLabel="add plan"
              onAdd={() => setAddPlanOpen(true)}
            >
              {loading ? <SkeletonRows /> : membershipPlans.length === 0 ? (
                <EmptyRow>no membership plans yet. click &quot;add plan&quot; to get started</EmptyRow>
              ) : (
                <>
                  <ColumnLabels cols={COLS.plans} labels={['name', 'price', 'interval', '']} />
                  {groupPlans(membershipPlans).map((group, gi) => {
                    const striped = gi % 2 === 0
                    if (group.length === 1) return renderPlanRow(group[0], { striped })
                    const first   = group[0]
                    const cheap   = group.reduce((a, b) => (b.amount < a.amount ? b : a))
                    const isOpen  = openGroups.has(first.id)
                    const name    = displayProductName(gymSlug, first.name)
                    const allOff  = group.every(p => !p.active)
                    return (
                      <div key={`group:${first.id}`}>
                        <Row
                          cols={COLS.plans}
                          striped={striped}
                          dim={allOff}
                          onClick={() => toggleGroup(first.id)}
                          className="cursor-pointer select-none"
                          name={
                            <button type="button" aria-expanded={isOpen} className="flex items-center gap-2 min-w-0 w-full text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-neutral-500 rounded">
                              <Chevron open={isOpen} size={13} />
                              <span className="text-sm text-white truncate" title={name}>{name}</span>
                              <span className="shrink-0 text-[11px] text-neutral-500">({group.length} tiers)</span>
                            </button>
                          }
                          meta={[
                            <Cell key="p" className="text-xs text-neutral-300 tabular-nums">{`from ${fmt(cheap.amount)}`}</Cell>,
                            <Cell key="i" className="text-xs text-neutral-500">{cheap.interval ?? ''}</Cell>,
                          ]}
                          actions={null}
                        />
                        <Collapse open={isOpen}>
                          {group.map(p => renderPlanRow(p, { striped, child: true }))}
                        </Collapse>
                      </div>
                    )
                  })}
                </>
              )}
            </Section>

            {/* ── Guest Pass Types ──────────────────────────────────────────── */}
            <Section
              title="guest pass types"
              count={loading ? null : guestPasses.length}
              open={sectionOpen.passes}
              onToggle={() => toggleSection('passes')}
              addLabel="add guest pass type"
              onAdd={() => setAddPassOpen(true)}
            >
              {loading ? <SkeletonRows /> : guestPasses.length === 0 ? (
                <EmptyRow>no guest pass types yet. click &quot;add guest pass type&quot; to get started</EmptyRow>
              ) : (
                <>
                  <ColumnLabels cols={COLS.passes} labels={['name', 'price', 'passes', '']} />
                  {guestPasses.map((p, i) => (
                    <Row
                      key={p.priceId}
                      cols={COLS.passes}
                      striped={i % 2 === 0}
                      dim={!p.active}
                      name={
                        <div className="flex items-baseline gap-2 min-w-0">
                          <span className="text-sm text-white truncate" title={p.name}>{p.name}</span>
                          {p.priceLabel && <span className="text-[11px] text-neutral-500 truncate" title={displayLabel(p.priceLabel)}>{displayLabel(p.priceLabel)}</span>}
                          {!p.active && <span className="shrink-0 text-[10px] text-neutral-500">inactive</span>}
                        </div>
                      }
                      meta={[
                        <Cell key="p" className="text-xs text-neutral-300 tabular-nums">{fmt(p.amount)}</Cell>,
                        <PassesEditor key="q" product={p} onSave={savePasses} />,
                      ]}
                      actions={<>
                        <Toggle on={p.active} disabled={togglingId === p.priceId} onClick={() => toggleActive('guestPass', p, !p.active)} />
                        <IconButton title="edit" onClick={() => setEditPass(p)}><Pencil size={13} /></IconButton>
                        <IconButton title="delete permanently" danger disabled={deletingId === p.priceId} onClick={() => deletePrice('guestPass', p)}><Trash2 size={13} /></IconButton>
                      </>}
                    />
                  ))}
                </>
              )}
            </Section>

            {/* ── Coupons ───────────────────────────────────────────────────── */}
            <Section
              title="coupons"
              count={couponsLoading ? null : coupons.length}
              open={sectionOpen.coupons}
              onToggle={() => toggleSection('coupons')}
              addLabel="add coupon"
              onAdd={() => setAddCouponOpen(true)}
            >
              {couponsErr ? (
                <div className="flex flex-col items-center justify-center h-32 gap-3">
                  <p className="text-xs text-rose-400">{couponsErr}</p>
                  <button onClick={loadCoupons} className="text-xs text-neutral-400 border border-neutral-700 rounded-lg px-3 py-1.5 hover:text-white transition-colors">retry</button>
                </div>
              ) : couponsLoading ? <SkeletonRows n={2} /> : coupons.length === 0 ? (
                <EmptyRow>no coupons yet. click &quot;add coupon&quot; to get started</EmptyRow>
              ) : (() => {
                const active   = coupons.filter(c => c.active)
                const inactive = coupons.filter(c => !c.active)
                return (
                  <>
                    <ColumnLabels cols={COLS.coupons} labels={['code', 'restrictions', 'discount', 'duration', 'applies to', '']} />
                    {active.length === 0 && <p className="px-5 py-4 text-xs text-neutral-600">no active coupons</p>}
                    {active.map((c, i) => renderCouponRow(c, i % 2 === 0))}
                    {inactive.length > 0 && (
                      <div className="border-t border-neutral-800/70">
                        <button
                          type="button"
                          aria-expanded={inactiveCouponsOpen}
                          onClick={() => setInactiveCouponsOpen(o => !o)}
                          className="w-full flex items-center gap-2 px-4 md:px-5 py-2.5 text-xs text-neutral-500 hover:text-neutral-300 hover:bg-white/[0.02] transition-colors"
                        >
                          <Chevron open={inactiveCouponsOpen} size={12} />
                          inactive ({inactive.length})
                        </button>
                        <Collapse open={inactiveCouponsOpen}>
                          {inactive.map((c, i) => renderCouponRow(c, i % 2 === 0))}
                        </Collapse>
                      </div>
                    )}
                  </>
                )
              })()}
            </Section>
          </>
        )}
      </main>

      {addPlanOpen && (
        <AddPlanModal onSave={createProduct} onClose={() => setAddPlanOpen(false)} saving={saving} />
      )}
      {addPassOpen && (
        <AddGuestPassModal onSave={createProduct} onClose={() => setAddPassOpen(false)} saving={saving} />
      )}
      {editPlan && (
        <AddPlanModal initial={editPlan} onSave={saveEditedPlan} onClose={() => setEditPlan(null)} saving={saving} />
      )}
      {editPass && (
        <AddGuestPassModal initial={editPass} onSave={saveEditedGuestPass} onClose={() => setEditPass(null)} saving={saving} />
      )}
      {addCouponOpen && (
        <AddCouponModal productSections={productSections} onSave={createCoupon} onClose={() => setAddCouponOpen(false)} saving={couponSaving} />
      )}
    </div>
  )
}
