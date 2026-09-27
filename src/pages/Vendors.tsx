import React, { useMemo, useRef, useState } from 'react'
import { Plus, Pencil, Trash2, Download, Upload, Search, ChevronRight } from 'lucide-react'
import type { Vendor, VendorStatus } from '../data/types'
import { useStore } from '../store'
import { Modal, useCanAct } from '../ui/helpers'
import { readSpreadsheet, downloadTemplateFile } from '../data/sheetImport'

const STATUSES: VendorStatus[] = ['Preferred', 'Active', 'Backup']
const emptyVendor = {
  name: '', categories: '', contact: '', email: '', phone: '',
  indicativePrice: '', tat: '', status: 'Active' as VendorStatus,
}

export default function Vendors() {
  const { vendors, addVendor, updateVendor, deleteVendor, importVendors, logActivity } = useStore()
  const canAct = useCanAct() // viewers browse the vendor list; add/edit/delete/import are staff actions
  const [q, setQ] = useState('')
  const [statusF, setStatusF] = useState('All')
  const prefCount = vendors.filter(v => v.status === 'Preferred').length
  const actCount = vendors.filter(v => v.status === 'Active').length
  const backCount = vendors.filter(v => v.status === 'Backup').length
  const [editing, setEditing] = useState<typeof emptyVendor & { id?: string } | null>(null)
  const [confirmDel, setConfirmDel] = useState<Vendor | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [importPreview, setImportPreview] = useState<{ rows: Partial<Vendor>[]; errors: string[] } | null>(null)
  const [importMsg, setImportMsg] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return vendors.filter(v => {
      if (statusF !== 'All' && v.status !== statusF) return false
      if (needle && !`${v.name} ${v.categories} ${v.contact} ${v.email}`.toLowerCase().includes(needle)) return false
      return true
    })
  }, [vendors, q, statusF])

  const saveEditing = () => {
    if (!editing) return
    if (!editing.name.trim()) { alert('Vendor name is required.'); return }
    if (editing.id) updateVendor(editing.id, { ...editing })
    else addVendor({ ...editing })
    setEditing(null)
  }

  // ---- template / import (row 1 = headers, data from line 2) ----
  const downloadTemplate = () => downloadTemplateFile(
    'rs-cables-vendors-template',
    ['Vendor Name', 'Categories', 'Contact Person', 'Email', 'Phone', 'Indicative Price', 'Lead Time (TAT)', 'Status'],
    ['Hindcon Industries', 'Armoured Cables', 'R. Mehta', 'sales@hindcon.in', '98300 11221', '3-core 25sqmm @ ₹34,800', '5-7 days', 'Preferred'],
  )

  const onImportFile = async (file: File) => {
    setImportMsg('')
    try {
      const rows = await readSpreadsheet(file)
      if (rows.length < 2) { setImportMsg('The file has no data rows (row 1 must be headers).'); return }
      const dataRows = rows.slice(1)
      const parsed: Partial<Vendor>[] = []
      const errors: string[] = []
      dataRows.forEach((r, i) => {
        const get = (name: string) => {
          const idx = rows[0].findIndex(h => h.toLowerCase().trim() === name.toLowerCase())
          return idx >= 0 ? (r[idx] ?? '').toString().trim() : ''
        }
        const name = get('Vendor Name') || get('Name')
        if (!name) return
        parsed.push({
          name,
          categories: get('Categories'),
          contact: get('Contact Person'),
          email: get('Email'),
          phone: get('Phone'),
          indicativePrice: get('Indicative Price'),
          tat: get('Lead Time (TAT)') || get('TAT'),
          status: (get('Status') || 'Active') as Vendor['status'],
        })
      })
      setImportPreview({ rows: parsed, errors })
    } catch (err) {
      setImportMsg(err instanceof Error ? err.message : 'Could not read the file.')
    }
  }

  const confirmImport = () => {
    if (!importPreview) return
    const res = importVendors(importPreview.rows)
    setImportMsg(`Imported: ${res.added} added, ${res.updated} updated${res.errors.length ? ` · ${res.errors.length} row(s) skipped` : ''}.`)
    setImportPreview(null)
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <div className="stack">
      {/* ============ Stat strip ============ */}
      <div className="inv-stats">
        <button type="button" className={'inv-stat' + (statusF === 'All' ? ' inv-stat-active' : '')} onClick={() => setStatusF('All')} title="Show every supply partner">
          <div className="inv-stat-num">{vendors.length}</div>
          <div className="inv-stat-label">Supply partners</div>
          <span className="inv-stat-cta">View all <ChevronRight size={12} /></span>
        </button>
        <button type="button" className={'inv-stat' + (statusF === 'Preferred' ? ' inv-stat-active' : '')} onClick={() => setStatusF('Preferred')} title="Filter: Preferred partners">
          <div className="inv-stat-num" style={{ color: '#16a34a' }}>{prefCount}</div>
          <div className="inv-stat-label">Preferred</div>
          <span className="inv-stat-cta">Filter <ChevronRight size={12} /></span>
        </button>
        <button type="button" className={'inv-stat' + (statusF === 'Active' ? ' inv-stat-active' : '')} onClick={() => setStatusF('Active')} title="Filter: Active vendors">
          <div className="inv-stat-num" style={{ color: '#2563eb' }}>{actCount}</div>
          <div className="inv-stat-label">Active</div>
          <span className="inv-stat-cta">Filter <ChevronRight size={12} /></span>
        </button>
        <button type="button" className={'inv-stat' + (statusF === 'Backup' ? ' inv-stat-active' : '')} onClick={() => setStatusF('Backup')} title="Filter: Backup vendors">
          <div className="inv-stat-num" style={{ color: '#64748b' }}>{backCount}</div>
          <div className="inv-stat-label">Backup</div>
          <span className="inv-stat-cta">Filter <ChevronRight size={12} /></span>
        </button>
        <div className="inv-stat">
          <div className="inv-stat-num">{new Set(vendors.flatMap(v => v.categories.split(',').map(c => c.trim()).filter(Boolean))).size}</div>
          <div className="inv-stat-label">Categories covered</div>
        </div>
      </div>

      <div className="card">
        <div className="card-head inv-head" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2>Vendors</h2>
            <p className="muted" style={{ fontSize: 13 }}>Supply partners for replenishment and out-of-stock SKUs, with indicative prices and TAT.</p>
          </div>
            <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
              {canAct && (
                <>
                  <button className="btn" onClick={downloadTemplate}><Download size={14} /> Template</button>
                  <button className="btn" onClick={() => { setImportOpen(true); setImportPreview(null); setImportMsg('') }}><Upload size={14} /> Import</button>
                  <button className="btn primary" onClick={() => setEditing({ ...emptyVendor })}><Plus size={14} /> Add vendor</button>
                </>
              )}
            </div>
        </div>

        <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--muted)' }} />
            <input className="input" style={{ paddingLeft: 30 }} placeholder="Search vendors…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <select className="input" style={{ maxWidth: 170 }} value={statusF} onChange={e => setStatusF(e.target.value)}>
            <option value="All">Status: All</option>
            {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th style={{ minWidth: 230 }}>Vendor</th>
                <th style={{ minWidth: 210 }}>Categories</th>
                <th style={{ minWidth: 150 }}>Contact</th>
                <th style={{ minWidth: 150 }}>Indicative price</th>
                <th style={{ minWidth: 100 }}>TAT</th>
                <th style={{ minWidth: 104 }}>Status</th>
                <th style={{ minWidth: 88 }}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(v => (
                <tr key={v.id} className="inv-row">
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                      <span className="vendor-avatar" title={v.name}>{v.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()}</span>
                      <div><b>{v.name}</b><div className="muted small">{v.email}</div></div>
                    </div>
                  </td>
                  <td>{v.categories.split(',').filter(Boolean).slice(0, 2).map((c, i) => <span key={i} className="cat-chip" style={{ marginRight: 4 }}>{c.trim()}</span>)}{v.categories.split(',').length > 2 && <span className="small muted">+{v.categories.split(',').length - 2}</span>}</td>
                  <td className="small">{v.contact}<div className="muted">{v.phone}</div></td>
                  <td className="small muted" style={{ maxWidth: 200 }}>{v.indicativePrice}</td>
                  <td><span className="tat-chip">⏱ {v.tat}</span></td>
                  <td>
                    <span className={'badge ' + (v.status === 'Preferred' ? 'green' : v.status === 'Active' ? 'blue' : 'grey')}>
                      <span className="dot" />{v.status}
                    </span>
                  </td>
                  <td>
                    <div className="row" style={{ gap: 4, justifyContent: 'flex-end' }}>
                      {canAct && (
                        <>
                          <button className="btn ghost sm" onClick={() => setEditing({ id: v.id, name: v.name, categories: v.categories, contact: v.contact, email: v.email, phone: v.phone, indicativePrice: v.indicativePrice, tat: v.tat, status: v.status })}><Pencil size={13} /></button>
                          <button className="btn ghost sm" onClick={() => setConfirmDel(v)}><Trash2 size={13} /></button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr><td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 24 }}>No vendors match the current filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {editing && <Modal onClose={() => setEditing(null)} title={editing.id ? 'Edit vendor' : 'Add vendor'} wide>
        {editing && (
          <div className="grid2" style={{ gap: 10 }}>
            <div className="field"><label className="label">Vendor name *</label><input className="input" value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} /></div>
            <div className="field"><label className="label">Categories</label><input className="input" value={editing.categories} onChange={e => setEditing({ ...editing, categories: e.target.value })} placeholder="House Wires, Solar Cables" /></div>
            <div className="field"><label className="label">Contact person</label><input className="input" value={editing.contact} onChange={e => setEditing({ ...editing, contact: e.target.value })} /></div>
            <div className="field"><label className="label">Email</label><input className="input" type="email" value={editing.email} onChange={e => setEditing({ ...editing, email: e.target.value })} /></div>
            <div className="field"><label className="label">Phone</label><input className="input" value={editing.phone} onChange={e => setEditing({ ...editing, phone: e.target.value })} /></div>
            <div className="field"><label className="label">Status</label>
              <select className="input" value={editing.status} onChange={e => setEditing({ ...editing, status: e.target.value as VendorStatus })}>
                {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="field"><label className="label">Indicative price</label><input className="input" value={editing.indicativePrice} onChange={e => setEditing({ ...editing, indicativePrice: e.target.value })} placeholder="FR 2.5 @ ₹1,760" /></div>
            <div className="field"><label className="label">Lead time (TAT)</label><input className="input" value={editing.tat} onChange={e => setEditing({ ...editing, tat: e.target.value })} placeholder="3–4 days" /></div>
            <div className="row modal-form-foot" style={{ gridColumn: '1 / -1' }}>
              <button className="btn" onClick={() => setEditing(null)}>Cancel</button>
              <button className="btn primary" onClick={saveEditing}>Save vendor</button>
            </div>
          </div>
        )}
      </Modal>}

      {importOpen && <Modal onClose={() => setImportOpen(false)} title="Import vendors" wide>
        <div className="stack">
          <p className="muted small">Upload the template as <b>.csv, .xlsx or .xls</b>. Row 1 must be the header row — data is read from line 2 onwards. Existing vendor names are updated in place, new names are added.</p>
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
              <div className="tbl-wrap" style={{ maxHeight: 220 }}>
                <table className="tbl">
                  <thead><tr><th>Name</th><th>Categories</th><th>Contact</th><th>Status</th></tr></thead>
                  <tbody>
                    {importPreview.rows.slice(0, 8).map((r, i) => (
                      <tr key={i}><td>{r.name}</td><td>{r.categories}</td><td>{r.contact}</td><td>{r.status}</td></tr>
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

      {confirmDel && <Modal onClose={() => setConfirmDel(null)} title="Delete vendor">
        <div className="stack">
          <p>Delete <b>{confirmDel?.name}</b>?</p>
            <div className="row modal-form-foot">
              <button className="btn" onClick={() => setConfirmDel(null)}>Cancel</button>
              <button className="btn danger" onClick={() => { if (confirmDel) { deleteVendor(confirmDel.id); logActivity('system', `Vendor deleted — ${confirmDel.name}`); setConfirmDel(null) } }}>Delete</button>
            </div>
        </div>
      </Modal>}
    </div>
  )
}
