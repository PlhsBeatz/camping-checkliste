#!/usr/bin/env node
/**
 * Lädt `.dev.vars` in `process.env`, bevor `next dev` startet (JWT_SECRET, API-Keys, …).
 * Kein Next-Instrumentation-Hook: Webpack würde sonst auch eine Edge-Variante bauen → kein `fs`.
 *
 * Standard ist Turbopack: übersetzt schneller und braucht deutlich weniger Speicher. Mit Webpack
 * erreichte `next dev` im E2E-Gesamtlauf die Speichergrenze, startete sich neu und laufende
 * Anfragen brachen mit ECONNRESET/ECONNREFUSED ab (lokal gemessen: 28 → 17 min, 0 statt 1 Neustart).
 * Produktion und CI bauen weiter mit Webpack (`next build` in OpenNext).
 *
 * Weiterleitung: `pnpm dev -- --port 3200` → `next dev --turbopack --port 3200`
 * Rückfall auf Webpack: `pnpm dev:webpack` bzw. Argument `--webpack`.
 */
import { spawn } from 'child_process'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { loadDevVars, applyDevVarsToProcessEnv } from '../dev-vars-node.mjs'

applyDevVarsToProcessEnv(loadDevVars())

const root = dirname(fileURLToPath(import.meta.url))
const projectRoot = join(root, '..')
const nextBin = join(projectRoot, 'node_modules', 'next', 'dist', 'bin', 'next')

const args = process.argv.slice(2)
const webpack = args.includes('--webpack')
const passthrough = args.filter((a) => a !== '--webpack' && a !== '--turbopack' && a !== '--turbo')
const nextArgs = ['dev', ...(webpack ? [] : ['--turbopack']), ...passthrough]

if (!webpack) {
  // Serwist baut den Service Worker nur mit Webpack. Unter `next dev` registriert die App ihn
  // ohnehin nicht (siehe pwa-update-prompt.tsx) – die Warnung ist hier also gegenstandslos.
  process.env.SERWIST_SUPPRESS_TURBOPACK_WARNING ??= '1'
}

const child = spawn(process.execPath, [nextBin, ...nextArgs], {
  stdio: 'inherit',
  env: process.env,
  cwd: projectRoot,
})

child.on('exit', (code, signal) => {
  if (signal) process.exit(1)
  process.exit(code ?? 0)
})
