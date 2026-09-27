// Production build script — bundles the app with esbuild and emits:
//   dist/index.html + dist/assets/*  (standard static deploy)
//   advent-chembio-app.html          (single self-contained file for sharing/preview)
import { build } from 'esbuild'
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'fs'

const out = 'dist'
rmSync(out, { recursive: true, force: true })
mkdirSync(`${out}/assets`, { recursive: true })

const result = await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  minify: true,
  sourcemap: false,
  splitting: false,
  format: 'iife',
  target: ['es2018'],
  outdir: `${out}/assets`,
  entryNames: 'app-[hash]',
  chunkNames: 'chunk-[hash]',
  assetNames: 'asset-[hash]',
  loader: { '.css': 'css' },
  define: { 'process.env.NODE_ENV': '"production"' },
  jsx: 'automatic',
  logLevel: 'info',
})

const outputs = result.outputFiles ?? []
// esbuild with outdir writes files itself; find the JS and CSS names
const files = readdirSync(`${out}/assets`)
const jsFile = files.find(f => f.endsWith('.js'))
const cssFile = files.find(f => f.endsWith('.css'))
const js = readFileSync(`${out}/assets/${jsFile}`, 'utf8')
const css = readFileSync(`${out}/assets/${cssFile}`, 'utf8')

const indexHtml = readFileSync('index.html', 'utf8')
const fontLinks = indexHtml.match(/<link[^>]*(fonts|gstatic)[^>]*>/g)?.join('\n    ') ?? ''

// ---- 1. Standard static build ----
writeFileSync(`${out}/index.html`, indexHtml.replace(
  /<script type="module"[^>]*><\/script>/,
  `<link rel="stylesheet" href="./assets/${cssFile}" />\n    <script defer src="./assets/${jsFile}"></script>`
))

// ---- 2. Single-file bundle (inline JS + CSS) ----
const single = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Advent Chembio — Sales & RFQ Workspace</title>
${fontLinks}
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<script>${js.replace(/<\/script>/gi, '<\\/script>')}</script>
</body>
</html>`
writeFileSync('advent-chembio-app.html', single)

console.log('\n✓ dist/index.html + assets ready')
console.log('✓ advent-chembio-app.html (single-file demo) ready')
