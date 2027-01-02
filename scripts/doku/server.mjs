#!/usr/bin/env node
/** Dev-Server mit Demo-Daten, gestellter Uhr und ohne Fremd-APIs (Port 3100). Siehe README.md. */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const hier = dirname(fileURLToPath(import.meta.url))
/** Zugang der Demo-Familie – existiert nur in der lokalen E2E-Datenbank */
export const DEMO_LOGIN = { email: 'katrin@example.com', password: 'demo-passwort-123' }
export const UHR_DATEI = join(tmpdir(), 'campcheck-doku-uhr.txt')

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(UHR_DATEI, '2026-07-15T10:00:00+02:00')
  const preload = join(hier, 'uhr.cjs').replaceAll('\\', '/')
  const kind = spawn(process.execPath, [join(hier, '..', 'next-dev.mjs'), '--port', '3100'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      NEXT_DEV_WRANGLER_ENV: 'e2e',
      // wie in playwright.config.ts
      JWT_SECRET: 'e2e-test-secret-nur-fuer-lokale-tests-0123456789',
      // Platzhalter, damit der Buchungsimport als eingerichtet gilt – Aufrufe sperrt uhr.cjs
      OPENROUTER_API_KEY: 'nur-fuer-screenshots',
      DOKU_UHR_DATEI: UHR_DATEI,
      NODE_OPTIONS: `--require "${preload}" --max-old-space-size=6144`,
    },
  })
  kind.on('exit', (code) => process.exit(code ?? 0))
}
