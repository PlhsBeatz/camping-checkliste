#!/usr/bin/env node
/**
 * E2E-Tests gegen den gebauten Worker (wie Produktion, inkl. Durable Object):
 *   pnpm test:e2e:build              → bauen + alle Tests
 *   pnpm test:e2e:build -- --skip-build e2e/smoke.spec.ts
 *                                    → vorhandenen Build nutzen, nur diese Spec
 *
 * Lint/Typprüfung fallen im Build weg (`E2E_BUILD=1`, siehe next.config.mjs) – die laufen in
 * `pnpm lint` / `tsc` bzw. im CI-Job „Checks“.
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// OpenNext unterstützt Windows nicht: der Build läuft durch, der Worker scheitert dann aber an
// Pfaden („Dynamic require of /.next/server/middleware-manifest.json“). Unter Windows WSL nutzen
// oder `pnpm test:e2e` (gegen `next dev`).
if (process.platform === 'win32' && !process.env.E2E_BUILD_FORCE) {
  console.error(
    '[e2e] Der gebaute Worker läuft unter Windows nicht (OpenNext). WSL nutzen oder `pnpm test:e2e`.\n' +
      '      Trotzdem versuchen: E2E_BUILD_FORCE=1'
  )
  process.exit(1)
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const skipBuild = args.includes('--skip-build')
const playwrightArgs = args.filter((a) => a !== '--skip-build')

function run(bin, binArgs, env) {
  const res = spawnSync(process.execPath, [join(root, 'node_modules', ...bin), ...binArgs], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  })
  if (res.status !== 0) process.exit(res.status ?? 1)
}

if (!skipBuild) {
  run(['@opennextjs', 'cloudflare', 'dist', 'cli', 'index.js'], ['build'], { E2E_BUILD: '1' })
}
run(['@playwright', 'test', 'cli.js'], ['test', ...playwrightArgs], { E2E_SERVER: 'build' })
