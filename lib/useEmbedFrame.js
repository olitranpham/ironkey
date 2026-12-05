'use client'

import { useEffect, useLayoutEffect, useState } from 'react'

/**
 * Embed support for public pages framed on a gym's own site.
 *
 * When the page is inside an iframe (window.self !== window.top):
 *  - sets <html data-embed>, which globals.css uses to drop the viewport
 *    min-height, page background and outer padding ([data-embed-root]) and
 *    hide page chrome ([data-embed-hide])
 *  - posts { type: 'ironkey:height', height } to the parent on load, on every
 *    `deps` change (step changes) and whenever the document resizes, throttled
 *    to one post per animation frame. Contains no member data, so '*' is fine.
 *
 * Height is the <html> element's own box height, not documentElement.scrollHeight:
 * scrollHeight never drops below the iframe's current viewport, so a page that
 * gets shorter (e.g. a step with less content) would never report it.
 *
 * Returns whether the page is framed (false during SSR / first render).
 */
export function useEmbedFrame(deps = []) {
  const [framed, setFramed] = useState(false)

  useLayoutEffect(() => {
    let inFrame = false
    try { inFrame = window.self !== window.top } catch { inFrame = true }   // cross-origin access throws → framed
    if (!inFrame) return
    document.documentElement.setAttribute('data-embed', '')
    setFramed(true)
    return () => document.documentElement.removeAttribute('data-embed')
  }, [])

  useEffect(() => {
    if (!framed) return
    let raf = 0
    let last = -1
    const post = () => {
      raf = 0
      const height = Math.ceil(document.documentElement.getBoundingClientRect().height)
      if (height === last) return
      last = height
      window.parent.postMessage({ type: 'ironkey:height', height }, '*')
    }
    const schedule = () => { if (!raf) raf = requestAnimationFrame(post) }

    const ro = new ResizeObserver(schedule)
    ro.observe(document.documentElement)
    ro.observe(document.body)
    window.addEventListener('load', schedule)
    schedule()
    return () => {
      ro.disconnect()
      window.removeEventListener('load', schedule)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [framed])

  // Step changes: re-post even if the observer coalesced the change
  useEffect(() => {
    if (!framed) return
    const raf = requestAnimationFrame(() => {
      window.parent.postMessage({ type: 'ironkey:height', height: Math.ceil(document.documentElement.getBoundingClientRect().height) }, '*')
    })
    return () => cancelAnimationFrame(raf)
  }, [framed, ...deps])   // eslint-disable-line react-hooks/exhaustive-deps

  return framed
}
