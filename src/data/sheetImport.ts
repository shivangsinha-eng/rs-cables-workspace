// Spreadsheet reader for mass import (Inventory + Vendors).
//
// The importers' text parsers already understand CSV/TSV rows, so this module
// bridges real Excel workbooks into that same text form:
//   .xlsx/.xls  -> SheetJS (loaded from CDN as a classic script, like pdf.js)
//                  first sheet -> rows -> tab-separated text
//   .csv/.txt   -> read as text directly (the caller keeps its old path)
//
// Tab separation keeps commas inside cell values intact; the text parsers
// already prefer tab when the pasted text contains one.

let libPromise: Promise<any> | null = null

// The single-file build inlines xlsx.full.min.js before the app script, so the
// global is normally already there (fully offline). CDN is only a fallback for
// dev-server runs without the local package.
const CDN = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js'

async function loadXlsx(): Promise<any> {
  if ((window as any).XLSX) return (window as any).XLSX
  if (!libPromise) {
    libPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = CDN
      s.async = true
      s.onload = () => {
        const lib = (window as any).XLSX
        if (!lib) { libPromise = null; return reject(new Error('Spreadsheet engine loaded but XLSX is missing.')) }
        resolve(lib)
      }
      s.onerror = () => {
        libPromise = null
        reject(new Error('Could not load the Excel reader (network blocked?). Save the file as CSV in Excel and upload that instead.'))
      }
      document.head.appendChild(s)
    })
  }
  return libPromise
}

/** True when the file is a binary Excel workbook this module should decode. */
export function isExcelFile(f: File): boolean {
  return /\.(xlsx|xls|xlsm|xlsb)$/i.test(f.name) || /excel|spreadsheetml/i.test(f.type)
}

/** Read any upload (xlsx/xls/csv/tsv/txt) into a 2-D grid of strings.
 *  Row 0 is expected to be the header row — callers read data from row 1 on. */
export async function readSpreadsheet(f: File): Promise<string[][]> {
  if (isExcelFile(f)) {
    const text = await fileToImportText(f) // tab-delimited, quoted where needed
    return parseDelimited(text)
  }
  return parseDelimited(await readAsText(f))
}

/** Parse CSV/TSV text into a grid — sniffs the delimiter, honours quotes. */
export function parseDelimited(text: string): string[][] {
  const rows = text.replace(/\r\n?/g, '\n').split('\n').filter(r => r.trim().length > 0)
  if (!rows.length) return []
  // sniff: tabs win if any row has one, else commas outside quotes
  const tabCount = (rows[0].match(/\t/g) ?? []).length
  const commaCount = (rows[0].match(/,/g) ?? []).length
  const delim = tabCount > 0 ? '\t' : ','
  void commaCount
  return rows.map(line => {
    const out: string[] = []
    let cur = ''
    let inQ = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (inQ) {
        if (c === '"') {
          if (line[i + 1] === '"') { cur += '"'; i++ } else inQ = false
        } else cur += c
      } else if (c === '"') inQ = true
      else if (c === delim) { out.push(cur); cur = '' }
      else cur += c
    }
    out.push(cur)
    return out.map(s => s.trim())
  })
}

/** Read any upload into delimited text the import parsers understand. */
export async function fileToImportText(f: File): Promise<string> {
  if (!isExcelFile(f)) return String(await readAsText(f) ?? '')
  const XLSX = await loadXlsx()
  const buf = await f.arrayBuffer()
  const wb = XLSX.read(buf, { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws) throw new Error('The workbook has no readable first sheet.')
  const grid: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' })
  // drop fully-empty leading/trailing rows
  while (grid.length && grid[0].every((c: any) => !String(c ?? '').trim())) grid.shift()
  while (grid.length && grid[grid.length - 1].every((c: any) => !String(c ?? '').trim())) grid.pop()
  if (!grid.length) throw new Error('The first sheet is empty — put the header on line 1 and data from line 2.')
  return grid
    .map(row => row.map(cell => {
      const s = String(cell ?? '')
      return /[\t"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
    }).join('\t'))
    .filter(r => r.trim())
    .join('\n')
}

function readAsText(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result ?? ''))
    r.onerror = () => reject(new Error('Could not read the file.'))
    r.readAsText(f)
  })
}

/** Download the import template as a real .xlsx workbook (row 1 = headers,
 *  one example data row on line 2 so users see the expected shape).
 *  Falls back to CSV if the XLSX engine is unavailable. */
export async function downloadTemplateFile(
  filenameBase: string,
  headers: string[],
  exampleRow: string[],
): Promise<void> {
  const grid = [headers, exampleRow]
  try {
    const XLSX = await loadXlsx()
    const ws = XLSX.utils.aoa_to_sheet(grid)
    ws['!cols'] = headers.map((h, i) => ({
      wch: Math.max(h.length + 2, ...exampleRow.map((c: string, j: number) => (j === i ? String(c).length + 2 : 0))),
    }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'Template')
    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer
    const blob = new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${filenameBase}.xlsx`
    a.click()
    URL.revokeObjectURL(a.href)
    return
  } catch {
    // engine unavailable — CSV fallback still matches the importer
  }
  const esc = (s: string) => (/[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s)
  const csv = [headers, exampleRow].map(r => r.map(esc).join(',')).join('\n') + '\n'
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${filenameBase}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}
