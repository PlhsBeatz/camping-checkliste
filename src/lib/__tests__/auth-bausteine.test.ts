import { describe, expect, it, vi } from 'vitest'
import type { D1Database } from '@cloudflare/workers-types'
import { shouldRotateAuthToken, TOKEN_ROTATE_IF_REMAINING_SEC, type JWTPayload } from '@/lib/auth'
import {
  formatLockMinutes,
  getLoginLockSeconds,
  getLoginRateLimitKeys,
  recordLoginFailure,
} from '@/lib/login-rate-limit'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'

const DAY = 24 * 60 * 60
const NOW = 1_800_000_000

function payload(exp?: number): JWTPayload {
  return { sub: 'u1', email: 'a@example.org', role: 'admin', tv: 0, exp }
}

describe('shouldRotateAuthToken', () => {
  it('rotiert kurz vor Ablauf', () => {
    expect(shouldRotateAuthToken(payload(NOW + TOKEN_ROTATE_IF_REMAINING_SEC - 1), NOW)).toBe(true)
  })

  it('lässt frische Tokens in Ruhe', () => {
    expect(shouldRotateAuthToken(payload(NOW + 60 * DAY), NOW)).toBe(false)
  })

  it('stellt Alt-Tokens mit zu langer Laufzeit um', () => {
    expect(shouldRotateAuthToken(payload(NOW + 365 * DAY), NOW)).toBe(true)
  })

  it('ohne exp keine Rotation', () => {
    expect(shouldRotateAuthToken(payload(undefined), NOW)).toBe(false)
  })
})

describe('Passwort-Regel', () => {
  it(`verlangt mindestens ${PASSWORD_MIN_LENGTH} Zeichen`, () => {
    expect(isPasswordLongEnough('a'.repeat(PASSWORD_MIN_LENGTH))).toBe(true)
    expect(isPasswordLongEnough('a'.repeat(PASSWORD_MIN_LENGTH - 1))).toBe(false)
    expect(isPasswordLongEnough(null)).toBe(false)
  })
})

/** Minimaler D1-Stub: merkt sich gebundene Statements und liefert feste Ergebnisse. */
function fakeDb(firstResult: unknown = null) {
  const bound: { sql: string; args: unknown[] }[] = []
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          bound.push({ sql, args })
          return { first: async () => firstResult, sql, args }
        },
      }
    },
    batch: vi.fn(async () => []),
  }
  return { db: db as unknown as D1Database, bound }
}

describe('Login-Rate-Limit', () => {
  it('bildet E-Mail- und gehashten IP-Schlüssel', async () => {
    const req = new Request('https://x/api/auth/login', { headers: { 'cf-connecting-ip': '203.0.113.7' } })
    const keys = await getLoginRateLimitKeys(req, 'a@example.org')
    expect(keys.emailKey).toBe('email:a@example.org')
    expect(keys.ipKey).toMatch(/^ip:[0-9a-f]{64}$/)
    expect(keys.ipKey).not.toContain('203.0.113.7')
  })

  it('ohne IP-Header nur der E-Mail-Schlüssel', async () => {
    const keys = await getLoginRateLimitKeys(new Request('https://x'), 'a@example.org')
    expect(keys.ipKey).toBeNull()
  })

  it('liefert die Restsperre in Sekunden', async () => {
    const { db } = fakeDb({ locked_until: NOW + 90 })
    expect(await getLoginLockSeconds(db, { emailKey: 'email:a', ipKey: null }, NOW)).toBe(90)
    const { db: offen } = fakeDb({ locked_until: NOW - 1 })
    expect(await getLoginLockSeconds(offen, { emailKey: 'email:a', ipKey: null }, NOW)).toBe(0)
  })

  it('zählt Fehlversuche für E-Mail und IP mit eigenen Grenzen', async () => {
    const { db, bound } = fakeDb()
    await recordLoginFailure(db, { emailKey: 'email:a', ipKey: 'ip:h' }, NOW)
    expect(bound.map((b) => b.args[0])).toEqual(['email:a', 'ip:h'])
    // Grenze je Konto strenger als je IP
    expect(bound[0]?.args[3]).toBeLessThan(bound[1]?.args[3] as number)
    expect(db.batch).toHaveBeenCalledOnce()
  })

  it('rundet die Sperrdauer auf volle Minuten auf', () => {
    expect(formatLockMinutes(1)).toBe(1)
    expect(formatLockMinutes(61)).toBe(2)
    expect(formatLockMinutes(0)).toBe(1)
  })
})
