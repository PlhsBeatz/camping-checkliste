import { expect, test } from '@playwright/test'

/**
 * Der Deploy-Workflow erkennt die neue Version an `build` (scripts/release/health-check.mjs).
 * Fehlt die Build-ID im gebauten Worker, würde das nächste Release nach dem Deploy stoppen –
 * das soll schon im PR auffallen.
 */
test('Health-Check meldet Datenbank und Build-ID', async ({ request }) => {
  const res = await request.get('/api/health?check=db')
  expect(res.status()).toBe(200)
  const body = await res.json()
  expect(body).toMatchObject({ ok: true, db: true })
  // In der CI stammt die Build-ID aus GITHUB_SHA (next.config.mjs); lokal ist sie leer.
  const sha = process.env.GITHUB_SHA
  if (sha && process.env.E2E_SERVER === 'build') expect(body.build).toBe(sha.slice(0, 7))
})
