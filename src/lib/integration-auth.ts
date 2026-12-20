import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import {
  findIntegrationTokenByBearer,
  type IntegrationTokenPurpose,
} from '@/lib/integration-db'
import { requireAuth, requireManageIntegrations } from '@/lib/api-auth'
import { apiErrorResponse } from '@/lib/api-error-response'
import type { Modul } from '@/lib/module'

function extractBearerToken(request: NextRequest): string | null {
  const auth = request.headers.get('authorization')
  if (!auth?.startsWith('Bearer ')) return null
  const token = auth.slice(7).trim()
  return token.length > 0 ? token : null
}

/** Bearer-Header oder (für Kalender-Abos) Query-Param `token`. */
export function extractIntegrationToken(request: NextRequest): string | null {
  const bearer = extractBearerToken(request)
  if (bearer) return bearer
  const fromQuery = request.nextUrl.searchParams.get('token')?.trim()
  return fromQuery && fromQuery.length > 0 ? fromQuery : null
}

export async function requireIntegrationAuth(
  request: NextRequest,
  options?: {
    allowQueryToken?: boolean
    /** Default `api` – Kalender-Token darf REST nicht nutzen und umgekehrt. */
    purpose?: IntegrationTokenPurpose
    /** Endpunkt gehört zu einem Modul: ist es im Team aus oder gesperrt → 403 `module_disabled` */
    modul?: Modul
  }
): Promise<
  { tokenId: string; tokenName: string; purpose: IntegrationTokenPurpose; mandantId: string } | NextResponse
> {
  const requiredPurpose = options?.purpose ?? 'api'
  const token = options?.allowQueryToken
    ? extractIntegrationToken(request)
    : extractBearerToken(request)
  if (!token) {
    return apiErrorResponse(401, 'unauthorized', options?.allowQueryToken
          ? 'Authorization: Bearer Token oder Query-Param token erforderlich'
          : 'Authorization: Bearer Token erforderlich')
  }
  const env = process.env as unknown as CloudflareEnv
  const db = await getDB(env)
  const row = await findIntegrationTokenByBearer(db, token)
  if (!row) {
    return apiErrorResponse(401, 'unauthorized', 'Ungültiger oder widerrufener Token')
  }
  if (row.purpose !== requiredPurpose) {
    return apiErrorResponse(401, 'unauthorized', requiredPurpose === 'calendar'
            ? 'Nur der Kalender-Token ist für diesen Endpunkt gültig'
            : 'Kalender-Token ist für die REST-API nicht gültig')
  }
  // Gesperrtes oder zur Löschung vorgemerktes Team: auch über Token keine Daten (wie withAuth)
  if (row.mandant_status !== 'aktiv') {
    return apiErrorResponse(403, 'tenant_locked')
  }
  if (options?.modul && !row.mandant_module.includes(options.modul)) {
    return apiErrorResponse(403, 'module_disabled')
  }
  return { tokenId: row.id, tokenName: row.name, purpose: row.purpose, mandantId: row.mandant_id }
}

export async function requireAdminOrIntegrationAuth(
  request: NextRequest
): Promise<{ mode: 'admin' } | { mode: 'token'; tokenId: string; tokenName: string } | NextResponse> {
  const bearer = extractBearerToken(request)
  if (bearer) {
    const tokenAuth = await requireIntegrationAuth(request)
    if (tokenAuth instanceof NextResponse) return tokenAuth
    return { mode: 'token', tokenId: tokenAuth.tokenId, tokenName: tokenAuth.tokenName }
  }
  const auth = await requireAuth(request)
  if (auth instanceof NextResponse) return auth
  const adminErr = requireManageIntegrations(auth.userContext)
  if (adminErr) return adminErr
  return { mode: 'admin' }
}
