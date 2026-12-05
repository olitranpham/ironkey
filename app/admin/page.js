'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { RefreshCw, Plus, X, Eye, EyeOff, ChevronDown, MoreHorizontal, AlertTriangle } from 'lucide-react'

// ── Helpers ───────────────────────────────────────────────────────────────────

function gymInitials(name) {
  return name.split(/\s+/).map(w => w[0] ?? '').join('').slice(0, 2).toUpperCase()
}

function MaskedInput({ label, value, onChange, placeholder }) {
  const [show, setShow] = useState(false)
  return (
    <div>
      {label && <label className="block text-xs text-neutral-500 mb-1.5">{label}</label>}
      <div className="relative">
        <input
          type={show ? 'text' : 'password'}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder ?? '••••••••'}
          className="w-full bg-[#292929] border border-neutral-700 rounded-lg px-3 pr-9 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500 transition-colors font-mono"
        />
        <button type="button" onClick={() => setShow(s => !s)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-600 hover:text-neutral-400 transition-colors">
          {show ? <EyeOff size={13} /> : <Eye size={13} />}
        </button>
      </div>
    </div>
  )
}

function Field({ label, value, onChange, placeholder, mono, tag, invalid }) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1.5">
        <label className="block text-xs text-neutral-500">{label}</label>
        {tag}
      </div>
      <input
        type="text"
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        aria-invalid={invalid || undefined}
        className={`w-full bg-[#292929] border rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 focus:outline-none focus:ring-1 transition-colors ${invalid ? 'border-red-500/70 focus:border-red-500 focus:ring-red-500/40' : 'border-neutral-700 focus:border-neutral-500 focus:ring-neutral-500'} ${mono ? 'font-mono' : ''}`}
      />
    </div>
  )
}

/** "set" / "not set" tag shown beside a webhook field's label */
function SetTag({ set }) {
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded ${set ? 'bg-emerald-500/10 text-emerald-400' : 'bg-white/5 text-neutral-500'}`}>
      {set ? 'set' : 'not set'}
    </span>
  )
}

/** An empty URL is fine (left as is); anything else must be a valid https URL */
function isValidWebhookUrl(value) {
  const v = value.trim()
  if (!v) return true
  try { return new URL(v).protocol === 'https:' } catch { return false }
}

// ── Gym card ──────────────────────────────────────────────────────────────────

// Integrations a gym is missing: stripe, plus whichever door-access provider
// it uses. accessProvider is a non-null enum (default SEAM); it's only missing
// on a just-created gym from the POST response, which is SEAM by default.
function gymIntegrations(gym) {
  const access = (gym.accessProvider ?? 'SEAM') === 'KISI'
    ? { name: 'kisi', on: Boolean(gym.hasKisi) }
    : { name: 'seam', on: Boolean(gym.hasSeam) }
  const list    = [{ name: 'stripe', on: Boolean(gym.hasStripe) }, access]
  return { list, missing: list.filter(i => !i.on).map(i => i.name) }
}

function GymStatus({ gym, summary }) {
  const { list, missing } = gymIntegrations(gym)
  if (missing.length === 0) {
    const label = `${list.map(i => i.name).join(' + ')} connected`
    return (
      <span className="inline-flex items-center gap-2">
        <span title={label} aria-label={label} className="w-2 h-2 rounded-full bg-emerald-500/70" />
        {summary?.lastError && (
          <span title={`last refresh failed: ${summary.lastError}`} className="text-[11px] text-amber-400/80 whitespace-nowrap">refresh failed</span>
        )}
      </span>
    )
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {missing.map(name => (
        <span key={name} title={`${name} not connected`} className="rounded-md bg-red-500/10 px-1.5 py-0.5 text-[11px] text-red-400 whitespace-nowrap">
          {name} ✕
        </span>
      ))}
    </span>
  )
}

function RowMenu({ onEdit, onOpenPortal }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return
    const onDown = e => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const onKey  = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const item = (label, fn) => (
    <button
      type="button"
      role="menuitem"
      onClick={e => { e.stopPropagation(); setOpen(false); fn() }}
      className="w-full text-left px-3 py-2 text-xs text-neutral-300 hover:text-white hover:bg-white/5 transition-colors whitespace-nowrap"
    >
      {label}
    </button>
  )

  return (
    <div ref={ref} className="relative" onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
      <button
        type="button"
        aria-label="gym actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
        className="p-1.5 rounded-md text-neutral-500 hover:text-white hover:bg-white/10 transition-colors"
      >
        <MoreHorizontal size={15} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-1 z-20 min-w-[180px] rounded-lg border border-neutral-800 bg-[#1c1c1c] shadow-2xl py-1">
          {item('edit', onEdit)}
          {item('open portal in new tab', onOpenPortal)}
        </div>
      )}
    </div>
  )
}

// One row per gym. The whole row opens the portal in this tab; the ⋯ menu doesn't.
// Under 768px it stacks: name + menu on line 1, status on line 2.
const GYM_COLS = 'md:grid md:grid-cols-[minmax(0,1fr)_72px_72px_128px_168px_40px] md:gap-x-4'

const usd0 = cents => (cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

function timeAgo(iso) {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (m < 1)  return 'just now'
  if (m < 60) return `${m}m ago`
  const h = Math.round(m / 60)
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`
}

// Exact MRR (from Stripe, cached) once a refresh has produced it; until then
// the live DB estimate, marked "est."
function MrrCell({ s }) {
  if (!s) return <span className="text-xs text-neutral-700">·</span>
  const asOf = s.asOf ? `stripe data as of ${timeAgo(s.asOf)}` : 'stripe data not refreshed yet'
  if (s.mrrExactCents != null) {
    return <span title={`${asOf}${s.mrrEstimateCents != null ? `; db estimate ${usd0(s.mrrEstimateCents)}` : ''}`} className="text-xs text-neutral-300 tabular-nums whitespace-nowrap">{usd0(s.mrrExactCents)}</span>
  }
  if (s.mrrEstimateCents != null) {
    return (
      <span title={`estimate from member prices; ${asOf}`} className="text-xs text-neutral-400 tabular-nums whitespace-nowrap">
        {usd0(s.mrrEstimateCents)} <span className="text-[10px] text-neutral-600">est.</span>
      </span>
    )
  }
  return <span className="text-xs text-neutral-700">·</span>
}

function Stat({ value, label, warn = false }) {
  if (value == null) return <span className="text-xs text-neutral-700">·</span>
  return (
    <span className={`text-xs tabular-nums whitespace-nowrap ${warn && value > 0 ? 'text-amber-400' : 'text-neutral-300'}`}>
      {value}<span className="md:hidden text-neutral-600"> {label}</span>
    </span>
  )
}

function GymRow({ gym, summary, striped, onEdit, onOpenPortal }) {
  const name = gym.name.toLowerCase()
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={() => onOpenPortal(gym)}
      onKeyDown={e => { if (e.key === 'Enter') onOpenPortal(gym) }}
      title={`open ${name} portal`}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${GYM_COLS} px-4 md:px-5 py-3 cursor-pointer hover:bg-white/5 focus:outline-none focus-visible:bg-white/5 transition-colors ${striped ? 'bg-white/[0.02]' : ''}`}
    >
      <span className="order-1 md:order-none flex-1 min-w-0 truncate text-sm text-white" title={name}>{name}</span>
      <div className="order-2 md:order-none md:col-start-6 md:row-start-1 flex justify-end">
        <RowMenu onEdit={() => onEdit(gym)} onOpenPortal={() => onOpenPortal(gym, { newTab: true })} />
      </div>
      <div className="order-3 basis-full h-0 md:hidden" />
      <div className="order-4 md:order-none md:col-start-2 md:row-start-1"><Stat value={summary?.activeCount} label="members" /></div>
      <div className="order-4 md:order-none md:col-start-3 md:row-start-1"><Stat value={summary?.overdueCount} label="overdue" warn /></div>
      <div className="order-4 md:order-none md:col-start-4 md:row-start-1"><MrrCell s={summary} /></div>
      <div className="order-4 md:order-none md:col-start-5 md:row-start-1 min-w-0"><GymStatus gym={gym} summary={summary} /></div>
    </div>
  )
}

function NeedsAttention({ gyms, summaries, onEdit }) {
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`
  const issues = gyms.flatMap(g => {
    const s = summaries[g.id]
    return [
      ...gymIntegrations(g).missing.map(name => ({ key: name, text: `${name} not connected` })),
      ...(s?.seamStuckCount  > 0 ? [{ key: 'seam-stuck', text: `${plural(s.seamStuckCount, 'seam code', 'seam codes')} stuck setting for over 1h` }] : []),
      ...(s?.foreignSubCount > 0 ? [{ key: 'foreign',    text: `${plural(s.foreignSubCount, 'subscription', 'subscriptions')} created outside ironkey (can't be changed from here)` }] : []),
    ].map(i => ({ ...i, gym: g }))
  })
  if (issues.length === 0) return null
  return (
    <div className="mb-4 rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-4 py-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-300 mb-2">
        <AlertTriangle size={12} /> needs attention
      </p>
      <ul className="flex flex-col gap-1">
        {issues.map(({ gym, key, text }) => (
          <li key={`${gym.id}:${key}`}>
            <button
              type="button"
              onClick={() => onEdit(gym)}
              className="text-left text-xs text-amber-200/80 hover:text-amber-100 hover:underline underline-offset-2 transition-colors"
            >
              {gym.name.toLowerCase()}: {text}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

// ── Add gym modal ─────────────────────────────────────────────────────────────

function AddGymModal({ onClose, onCreated, adminToken }) {
  const [gymName,  setGymName]  = useState('')
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState(null)

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true); setError(null)
    try {
      const res  = await fetch('/api/admin/gyms', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body:    JSON.stringify({ gymName, email, password }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error); return }
      onCreated(data.gym)
      onClose()
    } catch {
      setError('something went wrong')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={!loading ? onClose : undefined} />
      <div className="relative bg-[#1c1c1c] border border-neutral-800 rounded-xl w-full max-w-sm p-6 shadow-2xl">
        <div className="flex items-center justify-between mb-5">
          <p className="text-sm font-semibold text-white">add new gym</p>
          <button onClick={onClose} disabled={loading} className="p-1.5 rounded-lg text-neutral-600 hover:text-white hover:bg-white/5 transition-colors"><X size={14} /></button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <Field label="gym name"      value={gymName}  onChange={setGymName}  placeholder="gym name" />
          <Field label="owner email"   value={email}    onChange={setEmail}    placeholder="owner@gym.com" />
          <MaskedInput label="owner password" value={password} onChange={setPassword} placeholder="min 8 characters" />
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex gap-2 pt-2">
            <button type="button" onClick={onClose} disabled={loading} className="flex-1 py-2 rounded-lg text-xs font-medium border border-neutral-700 text-neutral-400 hover:text-white disabled:opacity-40 transition-colors">
              cancel
            </button>
            <button type="submit" disabled={loading} className="flex-1 py-2 rounded-lg text-xs font-medium bg-white text-[#1c1c1c] hover:bg-neutral-200 disabled:opacity-40 transition-colors">
              {loading ? 'creating…' : 'create gym'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Edit gym modal ────────────────────────────────────────────────────────────

function EditGymModal({ gym, onClose, onUpdated, onDeleted, adminToken }) {
  const [name,                   setName]                   = useState(gym.name)
  const [slug,                   setSlug]                   = useState(gym.slug)
  const [seamApiKey,             setSeamApiKey]             = useState('')
  const [seamDeviceId,           setSeamDeviceId]           = useState(gym.seamDeviceId ?? '')
  const [accessProvider,         setAccessProvider]         = useState(gym.accessProvider ?? 'SEAM')
  const [kisiApiKey,             setKisiApiKey]             = useState('')
  const [kisiPlaceId,            setKisiPlaceId]            = useState(gym.kisiPlaceId ?? '')
  const [kisiMemberGroupId,      setKisiMemberGroupId]      = useState(gym.kisiMemberGroupId ?? '')
  const [kisiWeekendGroupId,     setKisiWeekendGroupId]     = useState(gym.kisiWeekendGroupId ?? '')
  const [stripeAccountId,        setStripeAccountId]        = useState('')
  const [zapierMemberWebhookUrl,  setZapierMemberWebhookUrl]  = useState(gym.zapierMemberWebhookUrl  ?? '')
  const [zapierGuestWebhookUrl,   setZapierGuestWebhookUrl]   = useState(gym.zapierGuestWebhookUrl   ?? '')
  const [zapierOverdueWebhookUrl, setZapierOverdueWebhookUrl] = useState(gym.zapierOverdueWebhookUrl ?? '')
  const [zapierMembershipRequestWebhookUrl, setZapierMembershipRequestWebhookUrl] = useState(gym.zapierMembershipRequestWebhookUrl ?? '')
  const [leadWebhookUrl,         setLeadWebhookUrl]         = useState(gym.leadWebhookUrl ?? '')
  const [accessHoursStart,       setAccessHoursStart]       = useState(gym.accessHoursStart ?? '')
  const [accessHoursEnd,         setAccessHoursEnd]         = useState(gym.accessHoursEnd ?? '')
  const [accessLastEntry,        setAccessLastEntry]        = useState(gym.accessLastEntry ?? '')
  const [loading,         setLoading]         = useState(false)
  const [saved,           setSaved]           = useState(false)
  const [error,           setError]           = useState(null)
  const [zapierOpen,      setZapierOpen]      = useState(false)
  const [invalidZapier,   setInvalidZapier]   = useState([])   // keys of webhook fields that failed validation
  const [confirmDelete,   setConfirmDelete]   = useState(false)
  const [confirmSlug,     setConfirmSlug]     = useState('')
  const [deleting,        setDeleting]        = useState(false)

  // Zapier webhook fields — grouped in one collapsible section
  const zapierFields = [
    { key: 'member',             label: 'member',              value: zapierMemberWebhookUrl,            set: setZapierMemberWebhookUrl },
    { key: 'guest',              label: 'guest',               value: zapierGuestWebhookUrl,             set: setZapierGuestWebhookUrl },
    { key: 'overdue',            label: 'overdue',             value: zapierOverdueWebhookUrl,           set: setZapierOverdueWebhookUrl },
    { key: 'membershipRequests', label: 'membership requests', value: zapierMembershipRequestWebhookUrl, set: setZapierMembershipRequestWebhookUrl },
    { key: 'leadInvites',        label: 'lead invites',        value: leadWebhookUrl,                    set: setLeadWebhookUrl },
  ]
  const zapierSetCount = zapierFields.filter(f => f.value.trim()).length

  async function handleSubmit(e) {
    e.preventDefault()
    // Invalid webhook URL → open the section and highlight it; nothing is sent
    const badZapier = zapierFields.filter(f => !isValidWebhookUrl(f.value))
    setInvalidZapier(badZapier.map(f => f.key))
    if (badZapier.length) {
      setZapierOpen(true)
      setError(`${badZapier.map(f => f.label).join(', ')} webhook url must be a valid https:// url`)
      return
    }
    setLoading(true); setError(null)
    try {
      const res  = await fetch(`/api/admin/gyms/${gym.id}`, {
        method:  'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body:    JSON.stringify({ name, slug, seamApiKey, seamDeviceId, accessProvider, kisiApiKey, kisiPlaceId, kisiMemberGroupId, kisiWeekendGroupId, stripeAccountId, zapierMemberWebhookUrl, zapierGuestWebhookUrl, zapierOverdueWebhookUrl, zapierMembershipRequestWebhookUrl, leadWebhookUrl, accessHoursStart, accessHoursEnd, accessLastEntry }),
      })
      const data = await res.json()
      if (!res.ok) { setError(data.error); return }
      onUpdated({ ...gym, ...data.gym })
      setSaved(true)
      setTimeout(onClose, 1200)
    } catch {
      setError('something went wrong')
    } finally {
      setLoading(false)
    }
  }

  async function handleDelete() {
    setDeleting(true); setError(null)
    try {
      const res = await fetch(`/api/admin/gyms/${gym.id}`, {
        method:  'DELETE',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body:    JSON.stringify({ confirmSlug: confirmSlug.trim() }),
      })
      if (!res.ok) { const d = await res.json(); setError(d.error); setDeleting(false); return }
      onDeleted(gym.id)
      onClose()
    } catch {
      setError('delete failed')
      setDeleting(false)
    }
  }

  // Lock background page scroll while the modal is open
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70" onClick={!loading ? onClose : undefined} />
      {/* Fixed header + footer; only the field area scrolls */}
      <div className="relative bg-[#1c1c1c] border border-neutral-800 rounded-xl w-full max-w-sm shadow-2xl flex flex-col max-h-[calc(100vh-64px)]">
        <div className="shrink-0 flex items-center justify-between px-6 pt-6 pb-5">
          <p className="text-sm font-semibold text-white">edit — {gym.name.toLowerCase()}</p>
          <button onClick={onClose} disabled={loading} className="p-1.5 rounded-lg text-neutral-600 hover:text-white hover:bg-white/5 transition-colors"><X size={14} /></button>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 min-h-0 overflow-y-auto px-6 space-y-3">
          <Field label="gym name" value={name} onChange={setName} />
          <Field label="slug"     value={slug} onChange={setSlug} mono />
          {/* Access — lock provider decides which fields show; switching only
              hides fields (their values stay and are saved as before) */}
          <div>
            <label className="block text-xs text-neutral-500 mb-1.5">lock provider</label>
            <select
              value={accessProvider}
              onChange={e => setAccessProvider(e.target.value)}
              className="w-full bg-[#292929] border border-neutral-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-neutral-500 focus:ring-1 focus:ring-neutral-500 transition-colors"
            >
              <option value="SEAM">seam</option>
              <option value="KISI">kisi</option>
            </select>
          </div>
          {accessProvider === 'KISI' ? (
            <>
              <Field label="kisi api key (write-only)" value={kisiApiKey} onChange={setKisiApiKey} placeholder={gym.hasKisi ? '••••••••' : 'not set'} />
              <Field label="kisi place id" value={kisiPlaceId} onChange={setKisiPlaceId} mono />
              <Field label="kisi member group id" value={kisiMemberGroupId} onChange={setKisiMemberGroupId} mono />
              <Field label="kisi weekend group id" value={kisiWeekendGroupId} onChange={setKisiWeekendGroupId} mono />
            </>
          ) : (
            <Field label="seam device id" value={seamDeviceId} onChange={setSeamDeviceId} mono />
          )}
          <div>
            <div className="grid grid-cols-3 gap-3 items-end">
              <Field label="opens"      value={accessHoursStart} onChange={setAccessHoursStart} placeholder="09:00" mono />
              <Field label="closes"     value={accessHoursEnd}   onChange={setAccessHoursEnd}   placeholder="21:00" mono />
              <Field label="last entry" value={accessLastEntry}  onChange={setAccessLastEntry}  placeholder="20:00" mono />
            </div>
            <p className="text-[11px] text-neutral-600 mt-1.5">
              times in {gym.timezone ?? 'the gym timezone'}. leave empty for 24/7. last entry applies to purchases.
            </p>
          </div>
          {/* Zapier webhooks — collapsed by default; every value is still sent on
              save exactly as before, so collapsing never blanks a stored URL */}
          <div className="border border-neutral-800 rounded-lg">
            <button
              type="button"
              onClick={() => setZapierOpen(o => !o)}
              aria-expanded={zapierOpen}
              className="w-full flex items-center justify-between px-3 py-2.5 text-xs text-neutral-300 hover:text-white transition-colors"
            >
              <span>zapier webhooks</span>
              <span className="flex items-center gap-2 text-neutral-500">
                {zapierSetCount} of {zapierFields.length} set
                <ChevronDown size={13} className={`transition-transform ${zapierOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>
            {zapierOpen && (
              <div className="px-3 pb-3 space-y-3 border-t border-neutral-800 pt-3">
                {zapierFields.map(f => (
                  <Field
                    key={f.key}
                    label={f.label}
                    value={f.value}
                    onChange={v => { f.set(v); setInvalidZapier(prev => prev.filter(k => k !== f.key)) }}
                    placeholder="https://hooks.zapier.com/…"
                    tag={<SetTag set={Boolean(f.value.trim())} />}
                    invalid={invalidZapier.includes(f.key)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Delete */}
          <div className="border-t border-neutral-800 pt-4 mt-2">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="w-full py-2 rounded-lg text-xs font-medium text-red-500/70 hover:text-red-400 hover:bg-red-500/5 border border-transparent hover:border-red-900 transition-colors"
              >
                delete gym
              </button>
            ) : (
              <div className="space-y-2">
                <p className="text-xs text-red-400 text-center">this will permanently delete <span className="font-semibold">{gym.name.toLowerCase()}</span> and all its data</p>
                <input
                  type="text"
                  value={confirmSlug}
                  onChange={e => setConfirmSlug(e.target.value)}
                  placeholder={`type ${gym.slug} to confirm`}
                  className="w-full bg-[#252525] border border-red-900 rounded-lg px-3 py-2 text-xs text-white placeholder-neutral-600 font-mono focus:outline-none focus:border-red-700"
                />
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setConfirmDelete(false); setConfirmSlug('') }} disabled={deleting} className="flex-1 py-2 rounded-lg text-xs font-medium border border-neutral-700 text-neutral-400 hover:text-white disabled:opacity-40 transition-colors">
                    cancel
                  </button>
                  <button type="button" onClick={handleDelete} disabled={deleting || confirmSlug.trim() !== gym.slug} className="flex-1 py-2 rounded-lg text-xs font-medium bg-red-500/10 text-red-400 hover:bg-red-500/20 border border-red-900 disabled:opacity-40 transition-colors">
                    {deleting ? 'deleting…' : 'yes, delete'}
                  </button>
                </div>
              </div>
            )}
          </div>
          </div>

          {/* Footer — stays fixed below the scrolling fields */}
          <div className="shrink-0 px-6 pt-3 pb-6 border-t border-neutral-800 mt-3 space-y-2">
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex gap-2">
            <button type="button" onClick={onClose} disabled={loading} className="flex-1 py-2 rounded-lg text-xs font-medium border border-neutral-700 text-neutral-400 hover:text-white disabled:opacity-40 transition-colors">
              cancel
            </button>
            <button type="submit" disabled={loading || saved} className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors disabled:opacity-40 ${saved ? 'bg-emerald-500 text-white' : 'bg-white text-[#1c1c1c] hover:bg-neutral-200'}`}>
              {loading ? 'saving…' : saved ? '✓ saved' : 'save'}
            </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function AdminDashboard() {
  const router = useRouter()

  const [gyms,       setGyms]       = useState([])
  const [loading,    setLoading]    = useState(true)
  const [error,      setError]      = useState(null)
  const [addModal,   setAddModal]   = useState(false)
  const [editGym,    setEditGym]    = useState(null)
  const [adminToken, setAdminToken] = useState('')
  const [summaries,  setSummaries]  = useState({})   // gymId → summary (filled in after the list renders)
  const [summaryAsOf, setSummaryAsOf] = useState(null)

  useEffect(() => {
    document.title = 'ironkey admin portal'
    const t = localStorage.getItem('ik_admin_token')
    if (!t) { router.replace('/admin/login'); return }
    setAdminToken(t)
  }, [router])

  const fetchGyms = useCallback(async () => {
    const t = localStorage.getItem('ik_admin_token')
    if (!t) return
    setLoading(true); setError(null)
    try {
      const res  = await fetch('/api/admin/gyms', { headers: { Authorization: `Bearer ${t}` } })
      if (res.status === 401 || res.status === 403) { router.replace('/admin/login'); return }
      if (!res.ok) throw new Error()
      const { gyms } = await res.json()
      setGyms(gyms)
    } catch {
      setError('could not load gyms')
    } finally {
      setLoading(false)
    }
  }, [router])

  useEffect(() => { if (adminToken) fetchGyms() }, [adminToken, fetchGyms])

  // Stats load after the list is on screen and never block it. A stale cache
  // triggers a background refresh server-side; re-poll a few times until it lands.
  useEffect(() => {
    if (!adminToken || gyms.length === 0) return
    let cancelled = false, timer = null, polls = 0
    async function load() {
      try {
        const res = await fetch('/api/admin/gyms/summary', { headers: { Authorization: `Bearer ${adminToken}` } })
        if (!res.ok || cancelled) return
        const { summaries: list } = await res.json()
        if (cancelled) return
        setSummaries(Object.fromEntries(list.map(s => [s.gymId, s])))
        const times = list.map(s => s.asOf).filter(Boolean).map(Date.parse)
        setSummaryAsOf(times.length ? new Date(Math.min(...times)).toISOString() : null)
        if (list.some(s => s.refreshing) && polls++ < 4) timer = setTimeout(load, 15000)
      } catch {}
    }
    load()
    return () => { cancelled = true; clearTimeout(timer) }
  }, [adminToken, gyms.length])

  function logout() {
    localStorage.removeItem('ik_admin_token')
    router.replace('/admin/login')
  }

  // newTab: the ⋯ menu's "open portal in new tab"; a row click stays in this tab
  async function openPortal(gym, { newTab = false } = {}) {
    try {
      const res  = await fetch(`/api/admin/gyms/${gym.id}/impersonate`, {
        method:  'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      const data = await res.json()
      if (!res.ok) { alert(data.error ?? 'impersonate failed'); return }

      // Via the /auth/complete bridge
      const params = new URLSearchParams({
        ik_token: data.token,
        ik_gym:   JSON.stringify(data.gym),
        ik_role:  data.role,
      })
      if (newTab) window.open(`/auth/complete?${params}`, '_blank')
      else        window.location.assign(`/auth/complete?${params}`)
    } catch {
      alert('could not open portal')
    }
  }

  const totalActive = gyms.reduce((s, g) => s + g.active, 0)
  const totalGyms   = gyms.length

  return (
    <div className="min-h-screen bg-[#292929]">

      {/* ── Header ───────────────────────────────────────────────────────── */}
      <header className="sticky top-0 z-10 bg-[#1c1c1c] border-b border-neutral-800 h-14 flex items-center justify-between px-6">
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold text-white">ironkey admin portal</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={logout}
            className="rounded-lg border border-neutral-700 px-3 py-1.5 text-xs text-neutral-400 hover:text-white hover:border-neutral-600 transition-colors"
          >
            log out
          </button>
        </div>
      </header>

      {/* ── Main ─────────────────────────────────────────────────────────── */}
      <main className="max-w-6xl mx-auto px-6 py-8">

        {/* Toolbar */}
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex items-baseline gap-3 min-w-0">
            <p className="text-sm font-semibold text-white">gyms{loading ? '' : ` (${totalGyms})`}</p>
            {summaryAsOf && <p className="text-[11px] text-neutral-600 truncate">stripe + seam as of {timeAgo(summaryAsOf)}</p>}
          </div>
          <button
            onClick={() => setAddModal(true)}
            className="flex items-center gap-1.5 rounded-lg bg-white text-[#1c1c1c] px-3 py-1.5 text-xs font-semibold hover:bg-neutral-200 transition-colors"
          >
            <Plus size={13} /> add gym
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center h-64 gap-2">
            <RefreshCw size={16} className="text-neutral-600 animate-spin" />
            <span className="text-sm text-neutral-600">loading…</span>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3">
            <p className="text-sm text-red-400">{error}</p>
            <button onClick={fetchGyms} className="text-xs text-neutral-400 border border-neutral-700 rounded-lg px-3 py-1.5 hover:text-white transition-colors">retry</button>
          </div>
        ) : gyms.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 gap-2">
            <p className="text-sm text-neutral-500">no gyms yet</p>
            <button onClick={() => setAddModal(true)} className="text-xs text-neutral-400 border border-neutral-700 rounded-lg px-3 py-1.5 hover:text-white transition-colors">add the first gym</button>
          </div>
        ) : (
          <>
            <NeedsAttention gyms={gyms} summaries={summaries} onEdit={setEditGym} />
            <div className="bg-[#1c1c1c] border border-neutral-800 rounded-xl">
              <div className={`hidden ${GYM_COLS} px-5 py-2 border-b border-neutral-800 text-[10px] uppercase tracking-wider text-neutral-600`}>
                <span>name</span>
                <span>members</span>
                <span>overdue</span>
                <span>mrr</span>
                <span>status</span>
                <span className="text-right">actions</span>
              </div>
              {gyms.map((gym, i) => (
                <GymRow
                  key={gym.id}
                  gym={gym}
                  summary={summaries[gym.id]}
                  striped={i % 2 === 1}
                  onEdit={setEditGym}
                  onOpenPortal={openPortal}
                />
              ))}
            </div>
          </>
        )}
      </main>

      {/* ── Modals ───────────────────────────────────────────────────────── */}
      {addModal && (
        <AddGymModal
          adminToken={adminToken}
          onClose={() => setAddModal(false)}
          onCreated={newGym => setGyms(prev => [...prev, newGym])}
        />
      )}

      {editGym && (
        <EditGymModal
          gym={editGym}
          adminToken={adminToken}
          onClose={() => setEditGym(null)}
          onUpdated={updated => setGyms(prev => prev.map(g => g.id === updated.id ? updated : g))}
          onDeleted={id => { setGyms(prev => prev.filter(g => g.id !== id)); setEditGym(null) }}
        />
      )}
    </div>
  )
}
