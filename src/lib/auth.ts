/**
 * Authentifizierung mit PBKDF2 (Cloudflare Workers-kompatibel) und JWT
 * Kein next/headers — Client Components nutzen @/lib/user-roles.
 */

import * as jose from 'jose'

export type { SessionUser, UserRole } from '@/lib/user-roles'
export { isAdminRole, isOwnerRole } from '@/lib/user-roles'

const SALT_LENGTH = 16
const ITERATIONS = 100_000
const KEY_LENGTH = 32
const JWT_SECRET_ENV = 'JWT_SECRET'
const COOKIE_NAME = 'auth-token'
/** JWT- und Cookie-Laufzeit (gleich halten) */
const TOKEN_AGE_SEC = 90 * 24 * 60 * 60 // 90 Tage (aktive Nutzer bleiben über die Rotation angemeldet)

/** Wenn die verbleibende JWT-Lebensdauer darunter fällt, wird in der Middleware neu ausgestellt */
export const TOKEN_ROTATE_IF_REMAINING_SEC = 14 * 24 * 60 * 60 // 14 Tage

/**
 * Inhalt des Session-JWT. Rolle und Mitreisender stehen bewusst **nicht** darin – sie hängen an der
 * Mitgliedschaft im aktiven Team und kommen bei jeder Anfrage aus D1 (#402). Alt-Tokens aus 1.x
 * enthalten noch `role`/`mitreisender_id`; beides wird ignoriert.
 */
export interface JWTPayload {
  sub: string // user id
  email: string
  /** Aktives Team (Mandant); fehlt bei Alt-Tokens → älteste Mitgliedschaft */
  mid: string | null
  /** users.token_version beim Ausstellen – Abweichung = widerrufen (fehlt bei Alt-Tokens → 0) */
  tv: number
  exp?: number
  iat?: number
}

/** Session aus dem JWT inkl. Token-Version (nur serverseitig) */
export interface AuthSession {
  id: string
  email: string
  /** Aktives Team laut JWT – maßgeblich ist die Mitgliedschaft in D1 (`requireAuth`) */
  mandantId: string | null
  tokenVersion: number
}

/** Angaben zum Ausstellen eines Session-JWT */
export interface TokenSubject {
  id: string
  email: string
  /** Aktives Team; `null` = älteste Mitgliedschaft */
  mandantId: string | null
}

/** Passwort hashen mit PBKDF2-SHA256 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH))
  const enc = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: ITERATIONS,
      hash: 'SHA-256'
    },
    keyMaterial,
    KEY_LENGTH * 8
  )
  const hash = Array.from(new Uint8Array(bits))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
  const saltHex = Array.from(salt)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
  return `${ITERATIONS}:${saltHex}:${hash}`
}

/** Passwort gegen gespeicherten Hash prüfen */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [iterStr, saltHex, storedHashPart] = storedHash.split(':')
  if (!iterStr || !saltHex || !storedHashPart) return false
  const iterations = parseInt(iterStr, 10)
  if (isNaN(iterations) || iterations < 1000) return false

  const salt = new Uint8Array(saltHex.length / 2)
  for (let i = 0; i < salt.length; i++) {
    salt[i] = parseInt(saltHex.slice(i * 2, i * 2 + 2), 16)
  }

  const enc = new TextEncoder()
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    KEY_LENGTH * 8
  )
  const hash = Array.from(new Uint8Array(bits))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')

  return timingSafeEqual(hash, storedHashPart)
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let result = 0
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return result === 0
}

/** httpOnly-Session-Cookie: gleiche maxAge wie JWT */
export function getAuthCookieOptions(): {
  httpOnly: true
  secure: boolean
  sameSite: 'lax'
  maxAge: number
  path: string
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: TOKEN_AGE_SEC,
    path: '/'
  }
}

function getJwtSecret(): Uint8Array {
  const secret = process.env[JWT_SECRET_ENV]
  if (!secret || secret.length < 32) {
    throw new Error(
      `JWT_SECRET muss gesetzt sein (mind. 32 Zeichen). Setze z.B. in .dev.vars oder wrangler secret.`
    )
  }
  return new TextEncoder().encode(secret)
}

/** JWT erstellen; tokenVersion = aktuelle users.token_version */
export async function createToken(subject: TokenSubject, tokenVersion = 0): Promise<string> {
  const secret = getJwtSecret()
  const jwt = await new jose.SignJWT({
    email: subject.email,
    ...(subject.mandantId ? { mid: subject.mandantId } : {}),
    tv: tokenVersion
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(subject.id)
    .setIssuedAt()
    .setExpirationTime(TOKEN_AGE_SEC + 's')
    .sign(secret)
  return jwt
}

/** JWT verifizieren und Payload zurückgeben */
export async function verifyToken(token: string): Promise<JWTPayload | null> {
  try {
    return await verifyTokenWithSecret(token, getJwtSecret())
  } catch {
    return null
  }
}

/**
 * Wie verifyToken, aber mit explizit übergebenem Secret – für Code im Custom Worker
 * (worker.ts), der vor OpenNext läuft und das Secret aus `env` bekommt.
 */
export async function verifyTokenWithSecret(
  token: string,
  secret: Uint8Array
): Promise<JWTPayload | null> {
  try {
    const { payload } = await jose.jwtVerify(token, secret)
    return {
      sub: payload.sub as string,
      email: payload.email as string,
      mid: typeof payload.mid === 'string' && payload.mid ? payload.mid : null,
      tv: typeof payload.tv === 'number' ? payload.tv : 0,
      exp: payload.exp,
      iat: payload.iat
    }
  } catch {
    return null
  }
}

/** Token aus Request-Cookie lesen */
export function getTokenFromRequest(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie')
  if (!cookieHeader) return null
  const cookies = Object.fromEntries(
    cookieHeader.split(';').map(c => {
      const [k, v] = c.trim().split('=')
      return [k?.trim(), v?.trim()]
    })
  )
  return cookies[COOKIE_NAME] ?? null
}

/** Session aus Request ermitteln */
export async function getSession(request: Request): Promise<AuthSession | null> {
  const token = getTokenFromRequest(request)
  if (!token) return null
  const payload = await verifyToken(token)
  if (!payload) return null
  return {
    id: payload.sub,
    email: payload.email,
    mandantId: payload.mid,
    tokenVersion: payload.tv
  }
}

export { COOKIE_NAME, TOKEN_AGE_SEC }

/**
 * Vor Ablauf neu ausstellen, solange das Token noch gültig ist.
 * Außerdem Alt-Tokens mit längerer Laufzeit als TOKEN_AGE_SEC (früher 1 Jahr) auf die
 * neue Laufzeit umstellen. Die Token-Version wandert unverändert mit – ein widerrufenes
 * Token bleibt also widerrufen (requireAuth prüft gegen D1).
 */
export function shouldRotateAuthToken(payload: JWTPayload, nowSec: number): boolean {
  if (payload.exp == null) return false
  const remaining = payload.exp - nowSec
  return remaining < TOKEN_ROTATE_IF_REMAINING_SEC || remaining > TOKEN_AGE_SEC + 24 * 60 * 60
}

/** Antwort für widerrufene/ungültige Sitzung: 401 und Cookie löschen (Middleware leitet dann zum Login) */
export function clearAuthCookie<T extends { cookies: { set: (name: string, value: string, opts: object) => unknown } }>(
  response: T
): T {
  response.cookies.set(COOKIE_NAME, '', { ...getAuthCookieOptions(), maxAge: 0 })
  return response
}
