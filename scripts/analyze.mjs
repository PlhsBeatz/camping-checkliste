#!/usr/bin/env node
/**
 * Bundle-Analyse (#261): `next build` mit aktivem `@next/bundle-analyzer`.
 * Reports landen in `.next/analyze/` (client.html, nodejs.html, edge.html).
 *
 * `pnpm analyze`        → HTML-Reports
 * `pnpm analyze -- json` → JSON-Reports (z. B. für Skripte/Vergleiche)
 *
 * Plattformneutral (Windows), daher kein `ANALYZE=true next build` im package.json.
 */
import { spawn } from 'child_process'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const nextBin = join(projectRoot, 'node_modules', 'next', 'dist', 'bin', 'next')
const mode = process.argv.includes('json') ? 'json' : 'true'

const child = spawn(process.execPath, [nextBin, 'build'], {
  stdio: 'inherit',
  env: { ...process.env, ANALYZE: mode },
  cwd: projectRoot,
})

child.on('exit', (code, signal) => {
  if (signal) process.exit(1)
  if (code === 0) console.log(`\nBundle-Reports: ${join(projectRoot, '.next', 'analyze')}`)
  process.exit(code ?? 0)
})
