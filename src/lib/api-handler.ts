/**
 * Einheitlicher Rahmen für API-Routen: Auth, Rollenprüfung, Body-/Query-Validierung (zod)
 * und Fehlerbehandlung.
 *
 * Neue Routen nur noch so anlegen:
 *
 *   const bodySchema = z.object({ titel: z.string().trim().min(1).max(200) })
 *
 *   export const POST = withAuth(
 *     async ({ db, body, userContext }) => {
 *       const id = await createX(db, body.titel)
 *       return NextResponse.json({ success: true, id }, { status: 201 })
 *     },
 *     { route: 'POST /api/x', schema: bodySchema, role: 'admin' }
 *   )
 *
 * - 400 bei ungültigem JSON/Body/Query (mit Feldhinweisen, ohne Interna)
 * - 401/403 wie `requireAuth` / `requireAdmin` / `requireSystemAdmin`
 * - 500: generische Meldung an den Client, Details nur ins Log
 * - `throw new ApiError(404, 'Nicht gefunden')` im Handler für bewusste Fehlerantworten
 *
 * Ausnahmen (Routen ohne `withAuth`, z. B. Login, Token-Endpunkte, Cron) stehen mit Begründung in
 * `API_ROUTES_OHNE_WITHAUTH` (unten re-exportiert); ein Wächter-Test meldet jede andere Route
 * ohne `withAuth`.
 */

import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import type { D1Database } from '@cloudflare/workers-types'
import { z } from 'zod'
import { requireAdmin, requireAuth, requireSystemAdmin } from '@/lib/api-auth'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { logger } from '@/lib/logger'
import type { UserContext } from '@/lib/permissions'
import type { AuthSession } from '@/lib/auth'

export { API_ROUTES_OHNE_WITHAUTH } from '@/lib/api-routes-ohne-withauth'

/** Meldung bei 500 – bewusst ohne Details (SQL, Schema, Stacktraces). */
export const INTERNAL_ERROR_MESSAGE = 'Interner Serverfehler'

/** Im Handler werfen, um eine bestimmte Fehlerantwort zu senden. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** Unerwarteten Fehler loggen und generisch beantworten. */
export function serverError(error: unknown, route: string): NextResponse {
  logger.error('API-Fehler', error, { route })
  return NextResponse.json({ success: false, error: INTERNAL_ERROR_MESSAGE }, { status: 500 })
}

/**
 * Query-Parameter gegen ein Schema prüfen – für Routen ohne `withAuth`.
 * Werte sind Strings: Zahlen per `z.coerce.number()`, Toleranz per `.catch(default)`.
 */
export function parseQuery<T extends z.ZodType>(
  request: Request,
  schema: T
): { data: z.infer<T> } | NextResponse {
  const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
  if (!parsed.success) {
    return NextResponse.json({ success: false, error: formatZodError(parsed.error) }, { status: 400 })
  }
  return { data: parsed.data }
}

/** zod-Fehler als kurze, lesbare Meldung („titel: Pflichtfeld; anzahl: …“). */
export function formatZodError(error: z.ZodError): string {
  const parts = error.issues.slice(0, 5).map((issue) => {
    const path = issue.path.join('.')
    return path ? `${path}: ${issue.message}` : issue.message
  })
  return `Ungültige Eingabe – ${parts.join('; ')}`
}

function badRequest(message: string): NextResponse {
  return NextResponse.json({ success: false, error: message }, { status: 400 })
}

/**
 * JSON-Body gegen ein Schema prüfen – für Routen ohne `withAuth` (Login, Bootstrap, Einladung …).
 * Liefert die Daten oder eine fertige 400-Antwort.
 */
export async function parseJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T
): Promise<{ data: z.infer<T> } | NextResponse> {
  let raw: unknown
  try {
    raw = await request.json()
  } catch {
    return badRequest('Ungültiger JSON-Body')
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return badRequest(formatZodError(parsed.error))
  return { data: parsed.data }
}

export type RequiredRole = 'admin' | 'system_admin'

export interface WithAuthOptions<
  TBody extends z.ZodType | undefined,
  TQuery extends z.ZodType | undefined,
> {
  /** Für Logs, z. B. 'POST /api/vacations' */
  route: string
  /** Schema für den JSON-Body (nur sinnvoll bei POST/PUT/PATCH/DELETE mit Body) */
  schema?: TBody
  /** Schema für Query-Parameter (Werte sind Strings – ggf. `z.coerce`) */
  query?: TQuery
  /** Mindestrolle; feinere Rechte (Wartung, Optimierung …) über `permission` */
  role?: RequiredRole
  /**
   * Feineres Recht nach der Rolle, vor dem Body-Parsing – z. B. `requireWriteWartung`.
   * Gibt eine Fehlerantwort (403) oder `null` zurück.
   */
  permission?: (userContext: UserContext) => NextResponse | null
}

type Infer<T> = T extends z.ZodType ? z.infer<T> : undefined

export interface AuthedContext<TBody, TQuery, TParams> {
  request: NextRequest
  db: D1Database
  env: CloudflareEnv
  session: AuthSession
  userContext: UserContext
  body: TBody
  query: TQuery
  params: TParams
}

type RouteContext<TParams> = { params: Promise<TParams> }

/**
 * Route-Handler mit Auth, optionaler Rollen- und zod-Prüfung und einheitlicher Fehlerbehandlung.
 */
export function withAuth<
  TParams extends Record<string, string | string[]> = Record<string, never>,
  TBody extends z.ZodType | undefined = undefined,
  TQuery extends z.ZodType | undefined = undefined,
>(
  handler: (ctx: AuthedContext<Infer<TBody>, Infer<TQuery>, TParams>) => Promise<Response>,
  options: WithAuthOptions<TBody, TQuery>
): (request: NextRequest, context: RouteContext<TParams>) => Promise<Response> {
  return async (request, context) => {
    try {
      const auth = await requireAuth(request)
      if (auth instanceof NextResponse) return auth
      const { userContext } = auth
      const session = auth.session as AuthSession

      if (options.role === 'admin') {
        const err = requireAdmin(userContext)
        if (err) return err
      } else if (options.role === 'system_admin') {
        const err = requireSystemAdmin(userContext)
        if (err) return err
      }
      if (options.permission) {
        const err = options.permission(userContext)
        if (err) return err
      }

      let body: unknown = undefined
      if (options.schema) {
        const parsed = await parseJsonBody(request, options.schema)
        if (parsed instanceof NextResponse) return parsed
        body = parsed.data
      }

      let query: unknown = undefined
      if (options.query) {
        const parsed = options.query.safeParse(Object.fromEntries(request.nextUrl.searchParams))
        if (!parsed.success) return badRequest(formatZodError(parsed.error))
        query = parsed.data
      }

      const env = process.env as unknown as CloudflareEnv
      const db = await getDB(env)
      const params = context?.params ? await context.params : ({} as TParams)

      return await handler({
        request,
        db,
        env,
        session,
        userContext,
        body: body as Infer<TBody>,
        query: query as Infer<TQuery>,
        params,
      })
    } catch (error) {
      if (error instanceof ApiError) {
        return NextResponse.json({ success: false, error: error.message }, { status: error.status })
      }
      return serverError(error, options.route)
    }
  }
}

/** Häufige Feldbausteine – Längenlimits gegen übergroße Eingaben. */
export const zText = (max = 500) => z.string().trim().max(max)
export const zRequiredText = (max = 500) => z.string().trim().min(1, 'Pflichtfeld').max(max)
export const zId = z.string().trim().min(1, 'Pflichtfeld').max(100)
/** Sortierposition; Clients schicken teils null aus der DB → wie „nicht gesetzt“ */
export const zReihenfolge = z.number().int().nullish().transform((v) => v ?? undefined)
/** Pauschalgewicht-Felder von Haupt-/Kategorien */
export const zPauschalFields = {
  pauschalgewicht: z.number().min(0).max(100_000).nullable().optional(),
  pauschal_pro_person: z.boolean().optional(),
  pauschal_transport_id: z.string().max(100).nullable().optional(),
}
/** E-Mail, normalisiert (trim + lowercase wie createUser/getUserByEmail) */
export const zEmail = z.string().trim().toLowerCase().pipe(z.email('Ungültige E-Mail').max(254))
/**
 * Passwort beim Anmelden: nur Obergrenze (PBKDF2 ist teuer – keine Megabyte-Strings hashen).
 * Für neue Passwörter zusätzlich `isPasswordLongEnough` bzw. `zNewPassword`.
 */
export const zPassword = z.string().min(1, 'Pflichtfeld').max(200, 'Höchstens 200 Zeichen')
/** ID-Feld ohne Pflicht (Route prüft Pflichtfelder selbst mit eigener Meldung) */
export const zOptId = z.string().trim().max(100)
/** Liste von IDs mit Obergrenze (Batch-Endpunkte) */
export const zIdList = (max = 1000) => z.array(zId).max(max)
/** Stückzahl / Menge */
export const zCount = z.number().min(0).max(100_000)
/** Gewicht in kg */
export const zWeight = z.number().min(0).max(100_000)
/**
 * Für umgestellte Alt-Routen: `.nullish().transform(legacyNull)` statt `.optional()`.
 * Clients schicken optionale Felder teils als `null`, obwohl die alten Body-Typen nur
 * `undefined` kannten. Zur Laufzeit wird `null` wie vor der Umstellung durchgereicht
 * (kein Verhaltenswechsel, z. B. „Feld leeren“), der Typ bleibt der bisherige.
 * Neue Routen: `.nullish()` verwenden und `null` bewusst behandeln.
 */
export function legacyNull<T>(v: T): Exclude<T, null> {
  return v as Exclude<T, null>
}
/** Beliebiges JSON-Objekt – für Routen, die Felder danach selbst einzeln prüfen */
export const zJsonObject = z.record(z.string(), z.unknown())
/** Boolean-Flag */
export const zFlag = z.boolean()
export const zPauschalGruppenModus = z.enum(['offen', 'einmal', 'pro_gruppe', 'ausgewaehlte_gruppen'])
/** YYYY-MM-DD, optional mit Zeitanteil */
export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Datum im Format JJJJ-MM-TT erwartet')
/** Optionales Datum: Formulare schicken leere Felder als '' – das bleibt erlaubt */
export const zOptionalDate = z.union([zDate, z.literal('')]).nullable().optional()
