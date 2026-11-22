import { expect, test as setup } from '@playwright/test'
import { ADMIN, AUTH_FILE, WARMUP_PATHS } from './helpers'

setup.setTimeout(300_000)

/** Erster Benutzer auf der frischen DB (System-Admin); Cookie für die übrigen Tests sichern. */
setup('Admin anlegen und Seiten vorkompilieren', async ({ request }) => {
  const res = await request.post('/api/auth/bootstrap', { data: ADMIN })
  expect(res.ok(), await res.text()).toBeTruthy()
  await request.storageState({ path: AUTH_FILE })

  // Dev-Server kompiliert on demand – sonst läuft der erste Test in Timeouts
  for (const path of WARMUP_PATHS) {
    await request.get(path, { timeout: 180_000 })
  }
})
