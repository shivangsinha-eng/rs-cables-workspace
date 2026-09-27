// pdf.js loader + page-to-canvas rasterizer.
//
// The bundled single-file app is a classic script (no ES module import maps),
// so we load Mozilla's pdf.js as a classic UMD script that defines window.pdfjsLib,
// and point its worker at a Blob URL so it works from file:// and any static host
// without same-origin worker files.
//
// Why rasterise: the card reader's OCR engine only understands pixels — PDFs
// (scanned or text-based) are drawn onto a canvas at 200 DPI and handed to the
// same OCR pipeline as photos.

let libPromise: Promise<any> | null = null

const CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js'
const WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js'

async function loadPdfLib(): Promise<any> {
  if ((window as any).pdfjsLib) return (window as any).pdfjsLib
  if (!libPromise) {
    libPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = CDN
      s.async = true
      s.onload = () => {
        const lib = (window as any).pdfjsLib
        if (!lib) { libPromise = null; return reject(new Error('pdf.js loaded but pdfjsLib is missing.')) }
        try {
          const blob = new Blob(['importScripts("' + WORKER + '");'], { type: 'text/javascript' })
          lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob)
        } catch { /* worker optional — falls back to fake worker */ }
        resolve(lib)
      }
      s.onerror = () => { libPromise = null; reject(new Error('Could not load the PDF engine (network blocked?). Try uploading a JPG/PNG photo of the card instead.')) }
      document.head.appendChild(s)
    })
  }
  return libPromise
}

/** Render each PDF page to a JPEG data URL at ~200 DPI (capped so huge scans stay fast). */
export async function pdfToImages(file: File, maxPages = 3): Promise<string[]> {
  const pdfjsLib = await loadPdfLib()
  const buf = await file.arrayBuffer()
  const doc = await pdfjsLib.getDocument({ data: buf }).promise
  const pages: string[] = []
  const count = Math.min(doc.numPages, maxPages)
  for (let i = 1; i <= count; i++) {
    const page = await doc.getPage(i)
    // 200 DPI (72 * 2.78) — sweet spot for OCR legibility vs speed
    const base = page.getViewport({ scale: 1 })
    const scale = Math.min(72 * 2.78 / 72, 2400 / Math.max(base.width, base.height))
    const viewport = page.getViewport({ scale: Math.max(scale, 1.2) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(viewport.width)
    canvas.height = Math.floor(viewport.height)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport }).promise
    pages.push(canvas.toDataURL('image/jpeg', 0.9))
  }
  return pages
}
