/**
 * Server-only Auth-Helfer (Next.js cookies).
 * Nicht aus Client Components importieren.
 */

import { cookies } from 'next/headers'
import { verifyToken, COOKIE_NAME, type AuthSession } from '@/lib/auth'

/**
 * Session aus Next.js cookies (Server Components) – nur das JWT, ohne D1.
 * Rolle und Rechte kommen aus der Mitgliedschaft (`requireAuth`), nicht von hier.
 */
export async function getSessionFromCookies(): Promise<AuthSession | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(COOKIE_NAME)?.value
  if (!token) return null
  const payload = await verifyToken(token)
  if (!payload) return null
  return {
    id: payload.sub,
    email: payload.email,
    mandantId: payload.mid,
    tokenVersion: payload.tv,
  }
}
