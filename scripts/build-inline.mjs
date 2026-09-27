// In-process production bundler (esbuild's service hangs in this sandbox; transformSync works).
// App files: transformed TSX/TS -> CommonJS in-process. Vendors: prebuilt CJS dists resolved
// with the real Node resolver and inlined verbatim, their requires rewritten at build time.
// Emits ONE classic <script> with a tiny lazy CommonJS runtime.
// Output: dist/index.html + rs-cables-app.html — fully offline, opens over file:// in Chrome.
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'fs'
import { join, dirname } from 'path'
import { createRequire } from 'module'
import { transformSync } from 'esbuild'

const ROOT = process.cwd()
const DIST = join(ROOT, 'dist')
const nodeRequire = createRequire(import.meta.url)
const warnings = []

// ---------- 1. app module graph (ESM/TSX -> CJS) ----------
const fileIds = new Map()   // relPath -> id
const appCode = new Map()   // relPath -> cjs code (require("@m/<id>") markers; vendor specs intact)
const order = []
let nextId = 1

const VENDOR_SPECS = ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client',
  'react-router-dom', 'recharts', 'lucide-react']

// Classic scripts inlined verbatim into the HTML (no require needed at runtime):
// the XLSX reader for inventory/vendor imports — bundled locally so imports
// work fully offline (no CDN dependency).

function resolveLocal(fromFile, spec) {
  const base = join(dirname(join(ROOT, fromFile)), spec)
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(cand)) return cand.slice(ROOT.length + 1).split('\\').join('/')
  }
  throw new Error(`cannot resolve "${spec}" from ${fromFile}`)
}

function walk(relPath) {
  if (fileIds.has(relPath)) return fileIds.get(relPath)
  const id = String(nextId++)
  fileIds.set(relPath, id)
  let code = readFileSync(join(ROOT, relPath), 'utf8')
  code = code.replace(/^\s*import\s*['"][^'"]*\.css['"]\s*;?\s*$/gm, '') // css inlined separately
  const { code: cjs } = transformSync(code, {
    loader: relPath.endsWith('.tsx') ? 'tsx' : 'ts', format: 'cjs', target: 'es2018',
    jsx: 'automatic', jsxImportSource: 'react', sourcefile: relPath,
  })
  // recurse into local deps FIRST so their ids exist before we rewrite this file
  for (const m of cjs.matchAll(/require\((['"])([^'"]+)\1\)/g)) {
    const spec = m[2]
    if (spec.startsWith('.')) walk(resolveLocal(relPath, spec))
    else if (!VENDOR_SPECS.includes(spec)) throw new Error(`unsupported import "${spec}" in ${relPath}`)
  }
  const rewritten = cjs.replace(/require\((['"])(\.[^'"]+)\1\)/g, (f, q, spec) => {
    const dep = resolveLocal(relPath, spec)
    return `require(${q}@m/${fileIds.get(dep)}${q})`
  })
  appCode.set(relPath, rewritten)
  order.push(relPath)
  return id
}

// ---------- 2. vendor closure via real Node resolution ----------
const vendKey = new Map()   // absPath -> "@v/<n>"
const vendCode = new Map()  // absPath -> rewritten code
let vendN = 0

function rewriteVendorRequires(absPath, code) {
  return code.replace(/require\((['"])([^'"]+)\1\)/g, (f, q, spec) => {
    try {
      const r = nodeRequire.resolve(spec, { paths: [dirname(absPath)] })
      ensureVendor(r)
      return `require(${q}${vendKey.get(r)}${q})`
    } catch {
      warnings.push(`unresolved require "${spec}" in ${absPath.slice(ROOT.length + 1)} (left as runtime error if invoked)`)
      return f
    }
  })
}

function ensureVendor(absPath) {
  if (vendKey.has(absPath)) return vendKey.get(absPath)
  const key = `@v/${vendN++}`
  vendKey.set(absPath, key) // pre-register before recursion (cycle-safe)
  let code = readFileSync(absPath, 'utf8')
  code = rewriteVendorRequires(absPath, code)
  vendCode.set(absPath, code)
  return key
}

// ---------- 3. assemble ----------
function build() {
  walk('src/main.tsx')
  const entryId = fileIds.get('src/main.tsx')

  for (const [i, spec] of VENDOR_SPECS.entries()) {
    const abs = nodeRequire.resolve(spec, { paths: [ROOT] })
    ensureVendor(abs)
  }
  const NAMES = ['React', 'ReactJsxRuntime', 'ReactDOM', 'ReactDOMClient',
    'ReactRouterDOM', 'Recharts', 'LucideReact']
  const specToName = Object.fromEntries(VENDOR_SPECS.map((s, i) => [s, NAMES[i]]))
  const bind = VENDOR_SPECS.map((s, i) =>
    `var ${NAMES[i]} = __req(${JSON.stringify(vendKey.get(nodeRequire.resolve(s, { paths: [ROOT] })))});`).join('\n')

  const vdefs = [...vendCode.entries()]
    .map(([abs, code]) => `R(${JSON.stringify(vendKey.get(abs))}, function(module, exports, require){\n${code}\n});`)
  const adefs = order.map(rel => {
    const code = appCode.get(rel).replace(
      /require\((['"])(react|react\/jsx-runtime|react-dom|react-dom\/client|react-router-dom|recharts|lucide-react)\1\)/g,
      (f, q, spec) => specToName[spec])
    return `R(${JSON.stringify('@m/' + fileIds.get(rel))}, function(module, exports, require){\n${code}\n});`
  })

  const css = readFileSync(join(ROOT, 'src/styles.css'), 'utf8')
  const xlsxLib = (() => {
    try { return readFileSync(join(ROOT, 'node_modules/xlsx/dist/xlsx.full.min.js'), 'utf8') } catch { return '' }
  })()
  const xlsxTag = xlsxLib ? `<script>${xlsxLib}</script>` : ''
  if (!xlsxLib) warnings.push('xlsx.full.min.js not found — Excel imports will fall back to CDN loading')

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>RS Cables &amp; Wires — RFQ Automation Workspace</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
<style>${css}</style>
</head>
<body>
<div id="root"></div>
${xlsxTag}
<script>
(function(){
var __cache = Object.create(null);
function R(k, f){ __cache[k] = { f: f, m: null }; }
function __req(s){
  var e = __cache[s];
  if (!e) throw new Error('module missing: ' + s);
  if (!e.m) { var m = { exports: {} }; e.m = m; e.f(m, m.exports, __req); }
  return e.m.exports;
}
/* browser shims for node-isms in vendor dists */
if (typeof window !== 'undefined') {
  if (!window.process) window.process = { env: { NODE_ENV: 'production' }, browser: true, nextTick: function(f){ setTimeout(f, 0); } };
  if (typeof window.global === 'undefined') window.global = window;
}
/* ---- vendor dists (prebuilt CJS, inlined verbatim; requires rewritten at build time) ---- */
${vdefs.join('\n')}
/* ---- singleton bindings ---- */
${bind}
/* ---- app modules (vendor requires bound to singletons) ---- */
${adefs.join('\n')}
/* ---- run entry ---- */
__req("@m/${entryId}");
window.__APP_BUNDLED__ = true;
})();
</script>
</body>
</html>`

  rmSync(DIST, { recursive: true, force: true })
  mkdirSync(DIST, { recursive: true })
  writeFileSync(join(DIST, 'index.html'), html)
  writeFileSync(join(ROOT, 'rs-cables-app.html'), html)
  console.log(`✓ single-file build — ${(html.length / 1024).toFixed(0)} KB, ${order.length} app modules, ${vendCode.size} vendor files`)
  if (warnings.length) console.log(`⚠ ${warnings.length} unresolved vendor requires:\n` + warnings.slice(0, 10).map(w => '  ' + w).join('\n'))
}

build()
