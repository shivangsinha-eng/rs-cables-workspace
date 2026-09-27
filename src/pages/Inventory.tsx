import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, Pencil, Trash2, Download, Upload, Search, AlertTriangle, ChevronRight } from 'lucide-react'
import type { Product, StockMovement } from '../data/types'
import { useStore } from '../store'
import { Modal, timeAgo, useCanAct } from '../ui/helpers'
import { readSpreadsheet, downloadTemplateFile } from '../data/sheetImport'

const PAGE_SIZE = 8

const emptyProduct = {
  sku: '', name: '', category: '', size: '', unit: 'unit',
  stock: '', reorderLevel: '', listPrice: '', acquisitionCost: '', location: '',
}

type StockFilter = 'All' | 'Healthy' | 'Low' | 'Out'

export default function Inventory() {
  const { products, movements, addProduct, updateProduct, deleteProduct, recordMovement, importProducts, logActivity } = useStore()
  const canAct = useCanAct() // viewers browse the catalogue; stock edits, imports and movements are staff actions

  const [q, setQ] = useState('')
  const [cat, setCat] = useState('All')
  const [stockF, setStockF] = useState<StockFilter>('All')
  const [page, setPage] = useState(1)

  // deep-link support: /inventory?stock=Low from Dashboard CTAs
  const [searchParams] = useSearchParams()
  useEffect(() => {
    const s = searchParams.get('stock')
    if (s === 'Low' || s === 'Out') setStockF(s)
  }, [searchParams])

  const categories = useMemo(() => ['All', ...Array.from(new Set(products.map(p => p.category).filter(Boolean)))], [products])

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return products.filter(p => {
      if (needle && !`${p.sku} ${p.name} ${p.category} ${p.location}`.toLowerCase().includes(needle)) return false
      if (cat !== 'All' && p.category !== cat) return false
      if (stockF === 'Healthy' && !(p.stock > p.reorderLevel)) return false
      if (stockF === 'Low' && !(p.stock > 0 && p.stock <= p.reorderLevel)) return false
      if (stockF === 'Out' && p.stock > 0) return false
      return true
    })
  }, [products, q, cat, stockF])

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const rows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const [editing, setEditing] = useState<typeof emptyProduct & { id?: string } | null>(null)
  const [confirmDel, setConfirmDel] = useState<Product | null>(null)
  const [mvFor, setMvFor] = useState<Product | null>(null)
  const [mvType, setMvType] = useState<'IN' | 'OUT' | 'ADJUST'>('IN')
  const [mvQty, setMvQty] = useState('')
  const [mvReason, setMvReason] = useState('')
  const [mvMsg, setMvMsg] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [importPreview, setImportPreview] = useState<{ rows: Partial<Product>[]; errors: string[] } | null>(null)
  const [importMsg, setImportMsg] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const lowCount = products.filter(p => p.stock <= p.reorderLevel).length

  const openNew = () => setEditing({ ...emptyProduct })
  const openEdit = (p: Product) => setEditing({
    id: p.id, sku: p.sku, name: p.name, category: p.category, size: p.size, unit: p.unit,
    stock: String(p.stock), reorderLevel: String(p.reorderLevel),
    listPrice: String(p.listPrice), acquisitionCost: String(p.acquisitionCost), location: p.location,
  })

  const saveEditing = () => {
    if (!editing) return
    if (!editing.sku.trim() || !editing.name.trim()) { alert('SKU and product name are required.'); return }
    const rec = {
      sku: editing.sku.trim(), name: editing.name.trim(), category: editing.category.trim() || 'Uncategorised',
      size: editing.size.trim(), unit: editing.unit.trim() || 'unit',
      stock: parseInt(editing.stock || '0', 10) || 0,
      reorderLevel: parseInt(editing.reorderLevel || '0', 10) || 0,
      listPrice: parseFloat(editing.listPrice || '0') || 0,
      acquisitionCost: parseFloat(editing.acquisitionCost || '0') || 0,
      location: editing.location.trim(),
    }
    if (editing.id) updateProduct(editing.id, rec)
    else addProduct(rec)
    setEditing(null)
  }

  const postMovement = () => {
    if (!mvFor) return
    const qty = parseInt(mvQty || '0', 10)
    if (!qty) { setMvMsg('Enter a quantity.'); return }
    const res = recordMovement(mvFor.sku, mvType, qty, mvReason.trim() || (mvType === 'IN' ? 'Stock in' : mvType === 'OUT' ? 'Dispatch' : 'Adjustment'), 'Shweta Nair')
    if (!res.ok) { setMvMsg(res.error ?? 'Could not post movement.'); return }
    setMvMsg('')
    setMvFor(null); setMvQty(''); setMvReason('')
  }

  // ---- template / import (data starts at line 2; row 1 is headers) ----
  const downloadTemplate = () => downloadTemplateFile(
    'rs-cables-inventory-template',
    ['SKU', 'Product Name', 'Category', 'Size / Construction', 'Unit', 'Stock', 'Reorder Level', 'List Price (INR)', 'Acquisition Cost (INR)', 'Location'],
    ['RS-FR-15', 'FR House Wire 1.5 sq mm', 'House Wires', '90 m coil', 'coil', '340', '80', '1450', '1180', 'WH-A · Rack 3'],
  )

  const onImportFile = async (file: File) => {
    setImportMsg('')
    try {
      const rows = await readSpreadsheet(file)
      if (rows.length < 2) { setImportMsg('The file has no data rows (row 1 must be headers).'); return }
      const dataRows = rows.slice(1) // skip header row
      const parsed: Partial<Product>[] = []
      const errors: string[] = []
      dataRows.forEach((r, i) => {
        const get = (name: string) => {
          const idx = rows[0].findIndex(h => h.toLowerCase().trim() === name.toLowerCase())
          return idx >= 0 ? (r[idx] ?? '').toString().trim() : ''
        }
        const sku = get('SKU')
        const name = get('Product Name') || get('Name')
        if (!sku && !name) return // blank line
        if (!sku || !name) { errors.push(`Row ${i + 2}: SKU and Product Name are required`); return }
        const num = (s: string) => { const n = parseFloat(s.replace(/[^0-9.\-]/g, '')); return Number.isNaN(n) ? undefined : n }
        parsed.push({
          sku, name,
          category: get('Category') || 'Uncategorised',
          size: get('Size / Construction') || get('Size'),
          unit: get('Unit') || 'unit',
          stock: num(get('Stock')),
          reorderLevel: num(get('Reorder Level')),
          listPrice: num(get('List Price (INR)') || get('List Price')),
          acquisitionCost: num(get('Acquisition Cost (INR)') || get('Acquisition Cost')),
          location: get('Location'),
        })
      })
      setImportPreview({ rows: parsed, errors })
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'Could not read the file.')
    }
  }

  const confirmImport = () => {
    if (!importPreview) return
    const res = importProducts(importPreview.rows)
    setImportMsg(`Imported: ${res.added} added, ${res.updated} updated${res.errors.length ? ` · ${res.errors.length} row(s) skipped` : ''}.`)
    setImportPreview(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <div className="stack">
      {/* ============ Stat strip ============ */}
      <div className="inv-stats">
        <button type="button" className={'inv-stat' + (stockF === 'All' ? ' inv-stat-active' : '')} onClick={() => { setStockF('All'); setPage(1) }} title="Show the full catalogue">
          <div className="inv-stat-num">{products.length}</div>
          <div className="inv-stat-label">SKUs in catalogue</div>
          <span className="inv-stat-cta">View all <ChevronRight size={12} /></span>
        </button>
        <button type="button" className={'inv-stat' + (stockF === 'Healthy' ? ' inv-stat-active' : '')} onClick={() => { setStockF('Healthy'); setPage(1) }} title="Filter: stock above reorder level">
          <div className="inv-stat-num" style={{ color: '#16a34a' }}>{products.filter(p => p.stock > p.reorderLevel).length}</div>
          <div className="inv-stat-label">Healthy stock</div>
          <span className="inv-stat-cta">Filter <ChevronRight size={12} /></span>
        </button>
        <button type="button" className={'inv-stat' + (stockF === 'Low' ? ' inv-stat-active' : '')} onClick={() => { setStockF('Low'); setPage(1) }} title="Filter: at or below reorder level">
          <div className="inv-stat-num" style={{ color: '#d97706' }}>{products.filter(p => p.stock > 0 && p.stock <= p.reorderLevel).length}</div>
          <div className="inv-stat-label">Low — reorder soon</div>
          <span className="inv-stat-cta">Filter <ChevronRight size={12} /></span>
        </button>
        <button type="button" className={'inv-stat' + (stockF === 'Out' ? ' inv-stat-active' : '')} onClick={() => { setStockF('Out'); setPage(1) }} title="Filter: zero on hand">
          <div className="inv-stat-num" style={{ color: '#dc2626' }}>{products.filter(p => p.stock === 0).length}</div>
          <div className="inv-stat-label">Out of stock</div>
          <span className="inv-stat-cta">Filter <ChevronRight size={12} /></span>
        </button>
        <div className="inv-stat">
          <div className="inv-stat-num">₹{Math.round(products.reduce((s, p) => s + p.stock * p.listPrice, 0) / 100000).toLocaleString('en-IN')}L</div>
          <div className="inv-stat-label">Stock value at list</div>
        </div>
      </div>

      <div className="card">
        <div className="card-head inv-head" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2>Inventory — cable catalogue</h2>
            <p className="muted" style={{ fontSize: 13 }}>The backbone every RFQ quotes from. Acquisition cost drives the smart-pricing floor.</p>
          </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {canAct && (
                <>
                  <button className="btn" onClick={downloadTemplate}><Download size={14} /> Template</button>
                  <button className="btn" onClick={() => { setImportOpen(true); setImportPreview(null); setImportMsg('') }}><Upload size={14} /> Import</button>
                  <button className="btn primary" onClick={openNew}><Plus size={14} /> Add SKU</button>
                </>
              )}
            </div>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
            <input className="input" style={{ paddingLeft: 30 }} placeholder="Search SKU, name, location…" value={q} onChange={e => { setQ(e.target.value); setPage(1) }} />
          </div>
          <select className="input" style={{ maxWidth: 190 }} value={cat} onChange={e => { setCat(e.target.value); setPage(1) }}>
            {categories.map(c => <option key={c} value={c}>{c === 'All' ? 'Category: All' : c}</option>)}
          </select>
          <select className="input" style={{ maxWidth: 170 }} value={stockF} onChange={e => { setStockF(e.target.value as StockFilter); setPage(1) }}>
            <option value="All">Stock status: All</option>
            <option value="Healthy">Stock status: Healthy</option>
            <option value="Low">Stock status: Low</option>
            <option value="Out">Stock status: Out</option>
          </select>
          {stockF !== 'All' && (
            <button className="btn ghost sm" onClick={() => setStockF('All')}>Clear filter</button>
          )}
        </div>

        {lowCount > 0 && (
          <div className="callout warn" style={{ marginBottom: 12 }}>
            <AlertTriangle size={14} /> {lowCount} SKU{lowCount === 1 ? '' : 's'} at or below reorder level — raise replenishment with vendors.
          </div>
        )}

        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ minWidth: 92 }}>SKU</th>
                <th style={{ minWidth: 200 }}>Product</th>
                <th style={{ minWidth: 132 }}>Category</th>
                <th style={{ minWidth: 170 }}>Stock level</th>
                <th style={{ minWidth: 118, textAlign: 'right' }}>List ₹ / acq.</th>
                <th style={{ minWidth: 118 }}>Location</th>
                <th style={{ minWidth: 118 }}></th>
              </tr>
            </thead>
            <tbody>
              {rows.map(p => {
                const low = p.stock <= p.reorderLevel
                const pct = Math.min(100, Math.round((p.stock / Math.max(1, p.reorderLevel * 2)) * 100))
                return (
                  <tr key={p.id} className="inv-row">
                    <td><span className="sku-chip">{p.sku}</span></td>
                    <td><b>{p.name}</b><div className="muted small">{p.size}</div></td>
                    <td><span className="cat-chip">{p.category}</span></td>
                    <td>
                      <div className="stock-bar-wrap" title={`${p.stock} on hand · reorder at ${p.reorderLevel}`}>
                        <div className={'stock-bar ' + (p.stock === 0 ? 'out' : low ? 'low' : 'ok')} style={{ width: `${Math.max(6, pct)}%` }} />
                      </div>
                      <div className="small muted" style={{ marginTop: 2 }}>{p.stock} / reorder {p.reorderLevel} {p.unit}</div>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <b>₹{p.listPrice.toLocaleString('en-IN')}</b>
                      <div className="muted small">acq ₹{p.acquisitionCost.toLocaleString('en-IN')}</div>
                    </td>
                    <td className="muted small">{p.location}</td>
                    <td>
                      <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                        {canAct && (
                          <>
                            <button className="btn ghost sm" title="Post movement" onClick={() => { setMvFor(p); setMvType('IN'); setMvQty(''); setMvReason(''); setMvMsg('') }}>±</button>
                            <button className="btn ghost sm" title="Edit" onClick={() => openEdit(p)}><Pencil size={13} /></button>
                            <button className="btn ghost sm" title="Delete" onClick={() => setConfirmDel(p)}><Trash2 size={13} /></button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {rows.length === 0 && (
                <tr><td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 24 }}>No SKUs match the current filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        {pageCount > 1 && (
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
            <span className="muted small">{filtered.length} SKUs · page {safePage} of {pageCount}</span>
            <div className="row" style={{ gap: 6 }}>
              <button className="btn sm" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}>Prev</button>
              <button className="btn sm" disabled={safePage >= pageCount} onClick={() => setPage(safePage + 1)}>Next</button>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-head"><h2>Stock movement log</h2></div>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>When</th><th>SKU</th><th>Product</th><th>Type</th><th style={{ textAlign: 'right' }}>Qty</th><th style={{ textAlign: 'right' }}>Balance</th><th>Reason</th><th>By</th></tr></thead>
            <tbody>
              {movements.slice(0, 12).map((m: StockMovement) => (
                <tr key={m.id}>
                  <td className="muted small">{timeAgo(m.at)}</td>
                  <td className="mono small">{m.sku}</td>
                  <td>{m.productName}</td>
                  <td><span className={'chip ' + (m.type === 'IN' ? 'green' : m.type === 'OUT' ? 'red' : 'amber')}>{m.type}</span></td>
                  <td style={{ textAlign: 'right' }}>{m.qty > 0 ? `+${m.qty}` : m.qty}</td>
                  <td style={{ textAlign: 'right' }}>{m.balanceAfter}</td>
                  <td className="muted small">{m.reason}</td>
                  <td className="muted small">{m.by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* add / edit modal */}
      {editing && <Modal onClose={() => setEditing(null)} title={editing.id ? 'Edit SKU' : 'Add SKU'} wide>
        {editing && (
          <div className="grid2" style={{ gap: 10 }}>
            <div className="field"><label className="label">SKU *</label><input className="input" value={editing.sku} onChange={e => setEditing({ ...editing, sku: e.target.value })} placeholder="RS-FR-25" /></div>
            <div className="field"><label className="label">Product name *</label><input className="input" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="FR House Wire 2.5 sq mm" /></div>
            <div className="field"><label className="label">Category</label><input className="input" value={editing.category} onChange={e => setEditing({ ...editing, category: e.target.value })} placeholder="House Wires" /></div>
            <div className="field"><label className="label">Size / construction</label><input className="input" value={editing.size} onChange={e => setEditing({ ...editing, size: e.target.value })} placeholder="90 m coil" /></div>
            <div className="field"><label className="label">Unit</label><input className="input" value={editing.unit} onChange={e => setEditing({ ...editing, unit: e.target.value })} /></div>
            <div className="field"><label className="label">Location</label><input className="input" value={editing.location} onChange={e => setEditing({ ...editing, location: e.target.value })} placeholder="WH-A · Rack 3" /></div>
            <div className="field"><label className="label">Stock on hand</label><input className="input" type="number" value={editing.stock} onChange={e => setEditing({ ...editing, stock: e.target.value })} /></div>
            <div className="field"><label className="label">Reorder level</label><input className="input" type="number" value={editing.reorderLevel} onChange={e => setEditing({ ...editing, reorderLevel: e.target.value })} /></div>
            <div className="field"><label className="label">List price ₹ (per {editing.unit || 'unit'})</label><input className="input" type="number" value={editing.listPrice} onChange={e => setEditing({ ...editing, listPrice: e.target.value })} /></div>
            <div className="field"><label className="label">Acquisition cost ₹ (internal)</label><input className="input" type="number" value={editing.acquisitionCost} onChange={e => setEditing({ ...editing, acquisitionCost: e.target.value })} /></div>
            <div className="row modal-form-foot" style={{ gridColumn: '1 / -1' }}>
              <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
              <button className="btn primary" onClick={saveEditing}>Save SKU</button>
            </div>
          </div>
        )}
      </Modal>}

      {/* movement modal */}
      {mvFor && <Modal onClose={() => setMvFor(null)} title={`Stock movement — ${mvFor.name}`}>
        {mvFor && (
          <div className="stack">
            <div className="muted small">On hand: <b>{mvFor.stock} {mvFor.unit}</b> · reorder at {mvFor.reorderLevel}</div>
            <div className="row" style={{ gap: 8 }}>
              {(['IN', 'OUT', 'ADJUST'] as const).map(t => (
                <button key={t} className={'btn sm ' + (mvType === t ? 'primary' : '')} onClick={() => setMvType(t)}>{t}</button>
              ))}
            </div>
            <div className="grid2" style={{ gap: 10 }}>
              <div className="field"><label className="label">Quantity ({mvFor.unit})</label><input className="input" type="number" value={mvQty} onChange={e => setMvQty(e.target.value)} /></div>
              <div className="field"><label className="label">Reason</label><input className="input" value={mvReason} onChange={e => setMvReason(e.target.value)} placeholder="GRN #, dispatch, correction…" /></div>
            </div>
            {mvMsg && <div className="login-error"><AlertTriangle size={13} /> {mvMsg}</div>}
            <div className="row modal-form-foot">
              <button className="btn" onClick={() => setMvFor(null)}>Cancel</button>
              <button className="btn primary" onClick={postMovement}>Post movement</button>
            </div>
          </div>
        )}
      </Modal>}

      {/* import modal */}
      {importOpen && <Modal onClose={() => setImportOpen(false)} title="Import inventory" wide>
        <div className="stack">
          <p className="muted small">Upload the template as <b>.csv, .xlsx or .xls</b>. Row 1 must be the header row — data is read from line 2 onwards. Existing SKUs are updated, new SKUs are added.</p>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn" onClick={downloadTemplate}><Download size={14} /> Download template</button>
            <button className="btn primary" onClick={() => fileRef.current?.click()}><Upload size={14} /> Choose file</button>
            <input
              ref={fileRef} type="file" accept=".csv,.xlsx,.xls,.txt,.tsv" style={{ display: 'none' }}
              onChange={e => { const f = e.target.files?.[0]; if (f) onImportFile(f) }}
            />
          </div>
          {importPreview && (
            <div className="stack" style={{ gap: 8 }}>
              <div className="small strong">Preview — {importPreview.rows.length} data row(s) found</div>
              <div className="table-wrap" style={{ maxHeight: 220 }}>
                <table className="tbl">
                  <thead><tr><th>SKU</th><th>Name</th><th>Category</th><th>Stock</th><th>List ₹</th><th>Acq. ₹</th></tr></thead>
                  <tbody>
                    {importPreview.rows.slice(0, 8).map((r, i) => (
                      <tr key={i}><td className="mono">{r.sku}</td><td>{r.name}</td><td>{r.category}</td><td>{r.stock ?? '—'}</td><td>{r.listPrice ?? '—'}</td><td>{r.acquisitionCost ?? '—'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {importPreview.errors.length > 0 && (
                <div className="callout warn">{importPreview.errors.map((e, i) => <div key={i} className="small">{e}</div>)}</div>
              )}
              <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
                <button className="btn" onClick={() => setImportPreview(null)}>Back</button>
                <button className="btn primary" onClick={confirmImport}>Import {importPreview.rows.length} row(s)</button>
              </div>
            </div>
          )}
          {importMsg && <div className="callout ok">{importMsg}</div>}
        </div>
      </Modal>}

      {/* delete confirm */}
      {confirmDel && <Modal onClose={() => setConfirmDel(null)} title="Delete SKU">
        <div className="stack">
          <p>Delete <b>{confirmDel?.name}</b> ({confirmDel?.sku}) from the catalogue? Past movements keep their history.</p>              <div className="row modal-form-foot">
                <button className="btn" onClick={() => setConfirmDel(null)}>Cancel</button>
                <button className="btn danger" onClick={() => { if (confirmDel) { deleteProduct(confirmDel.id); logActivity('stock', `SKU deleted — ${confirmDel.name} (${confirmDel.sku})`); setConfirmDel(null) } }}>Delete</button>
              </div>
        </div>
      </Modal>}
    </div>
  )
}
