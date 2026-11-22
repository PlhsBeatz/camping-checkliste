import { NextRequest, NextResponse } from 'next/server'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getUserByEmail } from '@/lib/db/users'
import { verifyPassword, createToken, COOKIE_NAME, getAuthCookieOptions } from '@/lib/auth'
import {
  getLoginRateLimitKeys,
  getLoginLockSeconds,
  recordLoginFailure,
  recordLoginSuccess,
  formatLockMinutes,
  type LoginRateLimitKeys,
} from '@/lib/login-rate-limit'
import type { D1Database } from '@cloudflare/workers-types'
import { userTokenVersion } from '@/lib/db/token-version'
import { logger } from '@/lib/logger'
import { z } from 'zod'
import { parseJsonBody, zEmail, zPassword } from '@/lib/api-handler'

const loginSchema = z.object({ email: zEmail, password: zPassword })

/**
 * Rate-Limit-Fehler (z. B. Migration 0078 noch nicht angewendet) dürfen den Login
 * nicht blockieren → fail-open, nur loggen.
 */
async function safely<T>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn()
  } catch (err) {
    logger.error(`Login-Rate-Limit (${label}) fehlgeschlagen`, err, { route: '/api/auth/login' })
    return fallback
  }
}

function tooManyAttempts(lockSec: number) {
  const minutes = formatLockMinutes(lockSec)
  return NextResponse.json(
    {
      success: false,
      error: `Zu viele fehlgeschlagene Anmeldeversuche. Bitte in ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'} erneut versuchen.`,
    },
    { status: 429, headers: { 'Retry-After': String(lockSec) } }
  )
}

async function failLogin(db: D1Database, keys: LoginRateLimitKeys, nowSec: number) {
  await safely('Fehlversuch', () => recordLoginFailure(db, keys, nowSec), undefined)
  return NextResponse.json(
    { success: false, error: 'Ungültige E-Mail oder Passwort' },
    { status: 401 }
  )
}

export async function POST(request: NextRequest) {
  try {
    // E-Mail wird wie in createUser/getUserByEmail normalisiert (trim + lowercase)
    const parsed = await parseJsonBody(request, loginSchema)
    if (parsed instanceof NextResponse) return parsed
    const { email, password } = parsed.data

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const nowSec = Math.floor(Date.now() / 1000)
    const keys = await getLoginRateLimitKeys(request, email)

    // Sperre VOR dem teuren PBKDF2 prüfen
    const lockSec = await safely('Prüfung', () => getLoginLockSeconds(db, keys, nowSec), 0)
    if (lockSec > 0) return tooManyAttempts(lockSec)

    const user = await getUserByEmail(db, email)
    if (!user) return failLogin(db, keys, nowSec)

    const valid = await verifyPassword(password, user.password_hash)
    if (!valid) return failLogin(db, keys, nowSec)

    await safely('Erfolg', () => recordLoginSuccess(db, keys, nowSec), undefined)

    const token = await createToken({
      id: user.id,
      email: user.email,
      role: user.role,
      mitreisender_id: user.mitreisender_id
    }, userTokenVersion(user))

    const response = NextResponse.json({ success: true })
    response.cookies.set(COOKIE_NAME, token, getAuthCookieOptions())
    return response
  } catch (error) {
    logger.error('Login error', error, { route: '/api/auth/login' })
    return NextResponse.json(
      { success: false, error: 'Login fehlgeschlagen' },
      { status: 500 }
    )
  }
}
