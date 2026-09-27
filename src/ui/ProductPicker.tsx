import React, { useEffect, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import type { Product } from '../data/types'

// Custom catalogue picker. Unlike <datalist>, focusing or clicking always opens
// the FULL catalogue list — picking a product never locks the field, and the ✕
// button swaps back to the picker instantly. Free-text entries are supported.
export default function ProductPicker({
  products,
  value,
  onPick,
  onClear,
  onFreeText,
  placeholder = 'Pick a SKU from the catalogue…',
  autoFocus = false,
}: {
  products: Product[]
  value: string
  onPick: (p: Product) => void
  onClear: () => void
  onFreeText: (text: string) => void
  placeholder?: string
  autoFocus?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [hi, setHi] = useState(0)
  const [up, setUp] = useState(false)
  const [listH, setListH] = useState(240)
  const wrapRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Fit the dropdown inside the visible dialog (the .modal card when used in
  // a modal, else the nearest scrollable ancestor): flip upward when the space
  // below is tight and clamp the height so it never spills out.
  const syncDir = () => {
    const el = wrapRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    let cont: HTMLElement | null = (el.closest('.modal') as HTMLElement | null)
    if (!cont) {
      let p: HTMLElement | null = el.parentElement
      while (p) {
        if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) { cont = p; break }
        p = p.parentElement
      }
    }
    const cb = cont?.getBoundingClientRect()
    const contBottom = cb ? Math.min(cb.bottom, window.innerHeight) : window.innerHeight
    const contTop = cb ? Math.max(cb.top, 0) : 0
    const spaceBelow = contBottom - r.bottom
    const spaceAbove = r.top - contTop
    const flip = spaceBelow < 250 && spaceAbove > spaceBelow
    setUp(flip)
    setListH(Math.max(140, Math.min(240, (flip ? spaceAbove : spaceBelow) - 12)))
  }
  const openList = () => { syncDir(); setOpen(true) }

  const selected = products.find(p => p.name === value) ?? null

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])

  useEffect(() => {
    const el = wrapRef.current?.querySelector('.pp-opt.hi')
    el?.scrollIntoView({ block: 'nearest' })
  }, [hi, open])

  const norm = (s: string) => s.toLowerCase().trim()
  const filtered = query.trim()
    ? products.filter(p =>
        [p.name, p.sku, p.category, p.size].some(
          f => (f ?? '').toLowerCase().includes(norm(query)),
        ))
    : products
  const shown = filtered.slice(0, 60)
  const exact = filtered.some(p => norm(p.name) === norm(query))

  const pick = (p: Product) => {
    setOpen(false)
    setQuery('')
    onPick(p)
  }
  const useFreeText = () => {
    if (!query.trim()) return
    setOpen(false)
    onFreeText(query.trim())
    setQuery('')
  }

  // Keep direction correct if the user scrolls while the list is open.
  useEffect(() => {
    if (!open) return
    const onScroll = () => syncDir()
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open])

  // A value is set and the picker is closed → show the compact chip.
  if (value && !open) {
    return (
      <div className="pp-wrap" ref={wrapRef}>
        <div className="pp-chip">
          <button type="button" className="pp-chip-btn" title="Change SKU"
            onClick={() => { setQuery(''); setHi(0); setOpen(true) }}>
            <span className="pp-chip-name">{value}</span>
            <span className="pp-chip-meta">
              {selected ? `${selected.sku} · ${selected.category} · ${selected.stock} ${selected.unit} in stock` : 'custom item'}
            </span>
          </button>
          <button type="button" className="pp-x" title="Clear SKU" onClick={() => { onClear(); setQuery('') }}>
            <X size={13} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="pp-wrap" ref={wrapRef}>
      <div className="pp-input-row">
        <input
          ref={inputRef}
          className="input"
          value={query}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onFocus={openList}
          onClick={openList}
          onChange={e => { setQuery(e.target.value); setOpen(true); setHi(0) }}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); openList(); setHi(h => Math.min(h + 1, shown.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)) }
            else if (e.key === 'Enter') {
              e.preventDefault()
              if (shown[hi]) pick(shown[hi])
              else if (value) { setOpen(false) }
              else useFreeText()
            }
            else if (e.key === 'Escape') { setOpen(false) }
          }}
          onBlur={() => { setTimeout(() => { if (!wrapRef.current?.contains(document.activeElement)) setOpen(false) }, 120) }}
        />
        <ChevronDown size={15} className="pp-caret" />
      </div>
      {open && (
        <div className={`pp-list${up ? ' up' : ''}`} style={{ maxHeight: listH }}>
          <div className="pp-head">Catalogue — {shown.length} of {filtered.length}{query ? ` matching “${query}”` : ''}</div>
          {shown.map((p, i) => (
            <button type="button" key={p.id} className={`pp-opt${i === hi ? ' hi' : ''}`}
              onMouseDown={e => { e.preventDefault(); pick(p) }}
              onMouseEnter={() => setHi(i)}>
              <span className="pp-name">{p.name}</span>
              <span className="pp-sub">{p.sku} · {p.category} · list ₹{p.listPrice.toLocaleString('en-IN')} · {p.stock} {p.unit} in stock</span>
            </button>
          ))}
          {shown.length === 0 && <div className="pp-empty">No catalogue match.</div>}
          {query.trim() && !exact && (
            <button type="button" className="pp-opt pp-free" onMouseDown={e => { e.preventDefault(); useFreeText() }}>
              <span className="pp-name">Use “{query.trim()}” as a custom item</span>
              <span className="pp-sub">fill price manually</span>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
