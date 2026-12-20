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
 * - `throw new ApiError(404, 'not_found', 'Urlaub nicht gefunden')` für bewusste Fehlerantworten
 * - Jede Fehlerantwort trägt einen festen `code` (#347, Liste in `api-error-codes.ts`);
 *   Alt-Stellen mit `NextResponse.json({ error }, { status })` ergänzt `withAuth` per Status
 *
 * Ausnahmen (Routen ohne `withAuth`, z. B. Login, Token-Endpunkte, Cron) stehen mit Begründung in
 * `API_ROUTES_OHNE_WITHAUTH` (unten re-exportiert); ein Wächter-Test meldet jede andere Route
 * ohne `withAuth`.
 */

import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'
import type { D1Database } from '@cloudflare/workers-types'
import { z } from 'zod'
import { requireAdmin, requireAuth, requireBetreiber } from '@/lib/api-auth'
import { getDB, type CloudflareEnv } from '@/lib/db/client'
import { logger } from '@/lib/logger'
import type { UserContext } from '@/lib/permissions'
import type { AuthSession } from '@/lib/auth'
import type { MandantKontext } from '@/lib/db/mitgliedschaften'
import {
  API_ERROR_DEFAULT_MESSAGES,
  apiErrorCodeForStatus,
  type ApiErrorCode,
  type ApiFieldError,
} from '@/lib/api-error-codes'
import { installZodErrorMap } from '@/lib/i18n/zod-errors'
import { modulPlattformVerfuegbar, type Modul } from '@/lib/module'
import { apiErrorResponse } from '@/lib/api-error-response'

// Deutsche Standardtexte für zod-Fehler ohne eigene Meldung (#350)
installZodErrorMap()

export { API_ROUTES_OHNE_WITHAUTH } from '@/lib/api-routes-ohne-withauth'
export { apiErrorResponse } from '@/lib/api-error-response'

export {
  API_ERROR_CODES,
  apiErrorCodeForStatus,
  type ApiErrorCode,
  type ApiFieldError,
} from '@/lib/api-error-codes'

/** Meldung bei 500 – bewusst ohne Details (SQL, Schema, Stacktraces). */
export const INTERNAL_ERROR_MESSAGE = API_ERROR_DEFAULT_MESSAGES.internal

/**
 * Im Handler werfen, um eine bestimmte Fehlerantwort zu senden:
 * `throw new ApiError(404, 'not_found', 'Urlaub nicht gefunden')`.
 * Ohne Meldung gilt der Standardtext des Codes.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ApiErrorCode,
    message?: string,
    /** Feldhinweise bei `validation` */
    public readonly fields?: ApiFieldError[]
  ) {
    super(message ?? API_ERROR_DEFAULT_MESSAGES[code])
    this.name = 'ApiError'
  }
}

/** Unerwarteten Fehler loggen und generisch beantworten. */
export function serverError(error: unknown, route: string): NextResponse {
  logger.error('API-Fehler', error, { route })
  return apiErrorResponse(500, 'internal', INTERNAL_ERROR_MESSAGE)
}

/**
 * Fehlerantwort ohne `code` um den Rückfall-Code aus dem Status ergänzen – Sicherheitsnetz: Routen antworten
 * seit #414 selbst mit Code (`apiErrorResponse`/`ApiError`, Wächter in `api-fehlercodes.test.ts`). Erfolgsantworten und Nicht-JSON bleiben unverändert.
 */
export async function withErrorCode(res: Response): Promise<Response> {
  if (res.status < 400 || !res.headers.get('content-type')?.includes('application/json')) return res
  let json: unknown
  try {
    json = await res.clone().json()
  } catch {
    return res
  }
  if (!json || typeof json !== 'object' || Array.isArray(json) || 'code' in json) return res
  const headers = new Headers(res.headers)
  headers.delete('content-length')
  return new NextResponse(
    JSON.stringify({ success: false, code: apiErrorCodeForStatus(res.status), ...json }),
    { status: res.status, statusText: res.statusText, headers }
  )
}

/** zod-Fehler als Feldliste (Pfad + Meldung) für `fields` */
export function zodFieldErrors(error: z.ZodError): ApiFieldError[] {
  return error.issues.slice(0, 20).map((issue) => ({
    path: issue.path.join('.'),
    message: issue.message,
  }))
}

/** zod-Fehler als 400 mit Code `validation`, Kurztext und Feldliste */
export function validationError(error: z.ZodError): NextResponse {
  return apiErrorResponse(400, 'validation', formatZodError(error), zodFieldErrors(error))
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
  if (!parsed.success) return validationError(parsed.error)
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
    return apiErrorResponse(400, 'validation', 'Ungültiger JSON-Body')
  }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return validationError(parsed.error)
  return { data: parsed.data }
}

/** Modul im Team eingeschaltet und plattformweit verfügbar (#255) */
export function modulWirksam(mandant: Pick<MandantKontext, 'module'>, modul: Modul): boolean {
  return (mandant.module ?? []).includes(modul) && modulPlattformVerfuegbar(modul, process.env as Record<string, unknown>)
}

/**
 * Mindestrolle „Admin“ für ganze Routen. Alles Feinere (Inhaber-Bereiche wie Integrationen oder
 * Datensicherung, Wartung, Optimierung …) über `permission` mit einer Fähigkeit (#348).
 */
export type RequiredRole = 'admin'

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
  /**
   * Route gehört zu einem abschaltbaren Modul (#255): nur, wenn es im aktiven Team eingeschaltet und nicht
   * gesperrt ist – sonst 403 `module_disabled`. Ob der Plattform-Schlüssel eines Fremd-API-Moduls gesetzt
   * ist, prüft `pruefeFremdApi` erst beim kostenpflichtigen Aufruf: Lesen und Aufräumen vorhandener Daten
   * (z. B. Buchungsimporte) geht auch ohne Schlüssel.
   */
  modul?: Modul
  /**
   * Betreiber-Route unter `/api/betrieb/**` (#410): nur mit `users.ist_betreiber`, ohne aktives Team.
   * Der Handler bekommt `betreiber` statt `tenant`/`userContext` – Inhalte eines Teams sind dort tabu.
   */
  operator?: boolean
}

/** Kontext einer Betreiber-Route: Plattformdaten, kein Team (#410) */
export interface BetriebContext<TBody, TQuery, TParams> {
  request: NextRequest
  db: D1Database
  env: CloudflareEnv
  betreiber: { userId: string; email: string }
  body: TBody
  query: TQuery
  params: TParams
}

type Infer<T> = T extends z.ZodType ? z.infer<T> : undefined

export interface AuthedContext<TBody, TQuery, TParams> {
  request: NextRequest
  db: D1Database
  env: CloudflareEnv
  session: AuthSession
  userContext: UserContext
  /** Aktives Team (Mandant) – nie aus Body/Query, sondern aus JWT + Mitgliedschaft (#402) */
  tenant: MandantKontext
  body: TBody
  query: TQuery
  params: TParams
}

type RouteContext<TParams> = { params: Promise<TParams> }

/**
 * Route-Handler mit Auth, optionaler Rollen- und zod-Prüfung und einheitlicher Fehlerbehandlung.
 * Mit `operator: true` eine Betreiber-Route (#410) mit `BetriebContext`.
 */
export function withAuth<
  TParams extends Record<string, string | string[]> = Record<string, never>,
  TBody extends z.ZodType | undefined = undefined,
  TQuery extends z.ZodType | undefined = undefined,
>(
  handler: (ctx: BetriebContext<Infer<TBody>, Infer<TQuery>, TParams>) => Promise<Response>,
  options: Omit<WithAuthOptions<TBody, TQuery>, 'role' | 'permission' | 'operator' | 'modul'> & { operator: true }
): (request: NextRequest, context: RouteContext<TParams>) => Promise<Response>
export function withAuth<
  TParams extends Record<string, string | string[]> = Record<string, never>,
  TBody extends z.ZodType | undefined = undefined,
  TQuery extends z.ZodType | undefined = undefined,
>(
  handler: (ctx: AuthedContext<Infer<TBody>, Infer<TQuery>, TParams>) => Promise<Response>,
  options: WithAuthOptions<TBody, TQuery> & { operator?: false }
): (request: NextRequest, context: RouteContext<TParams>) => Promise<Response>
export function withAuth<
  TParams extends Record<string, string | string[]> = Record<string, never>,
  TBody extends z.ZodType | undefined = undefined,
  TQuery extends z.ZodType | undefined = undefined,
>(
  handler: (
    ctx: AuthedContext<Infer<TBody>, Infer<TQuery>, TParams> & BetriebContext<Infer<TBody>, Infer<TQuery>, TParams>
  ) => Promise<Response>,
  options: WithAuthOptions<TBody, TQuery>
): (request: NextRequest, context: RouteContext<TParams>) => Promise<Response> {
  /** Body und Query prüfen – gemeinsam für Team- und Betreiber-Routen */
  const eingaben = async (request: NextRequest): Promise<{ body: unknown; query: unknown } | NextResponse> => {
    let body: unknown = undefined
    if (options.schema) {
      const parsed = await parseJsonBody(request, options.schema)
      if (parsed instanceof NextResponse) return parsed
      body = parsed.data
    }
    let query: unknown = undefined
    if (options.query) {
      const parsed = options.query.safeParse(Object.fromEntries(request.nextUrl.searchParams))
      if (!parsed.success) return validationError(parsed.error)
      query = parsed.data
    }
    return { body, query }
  }

  const runBetrieb = async (request: NextRequest, context: RouteContext<TParams>): Promise<Response> => {
    const auth = await requireBetreiber(request)
    if (auth instanceof NextResponse) return auth
    const e = await eingaben(request)
    if (e instanceof NextResponse) return e
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const params = context?.params ? await context.params : ({} as TParams)
    // Absichtlich ohne tenant/userContext: Zugriff darauf wäre undefined
    return handler({
      request,
      db,
      env,
      betreiber: auth.betreiber,
      body: e.body as Infer<TBody>,
      query: e.query as Infer<TQuery>,
      params,
    } as AuthedContext<Infer<TBody>, Infer<TQuery>, TParams> & BetriebContext<Infer<TBody>, Infer<TQuery>, TParams>)
  }

  const run = async (request: NextRequest, context: RouteContext<TParams>): Promise<Response> => {
    try {
      if (options.operator) return await runBetrieb(request, context)
      const auth = await requireAuth(request)
      if (auth instanceof NextResponse) return auth
      const { userContext } = auth
      const session = auth.session as AuthSession

      if (options.role === 'admin') {
        const err = requireAdmin(userContext)
        if (err) return err
      }
      if (options.permission) {
        const err = options.permission(userContext)
        if (err) return err
      }
      if (options.modul && !(userContext.mandant.module ?? []).includes(options.modul)) {
        return apiErrorResponse(403, 'module_disabled')
      }

      const e = await eingaben(request)
      if (e instanceof NextResponse) return e
      const { body, query } = e

      const env = process.env as unknown as CloudflareEnv
      const db = await getDB(env)
      const params = context?.params ? await context.params : ({} as TParams)

      return await handler({
        request,
        db,
        env,
        session,
        userContext,
        tenant: userContext.mandant,
        body: body as Infer<TBody>,
        query: query as Infer<TQuery>,
        params,
      } as AuthedContext<Infer<TBody>, Infer<TQuery>, TParams> & BetriebContext<Infer<TBody>, Infer<TQuery>, TParams>)
    } catch (error) {
      if (error instanceof ApiError) {
        return apiErrorResponse(error.status, error.code, error.message, error.fields)
      }
      return serverError(error, options.route)
    }
  }
  // Alle Fehlerantworten (auch Alt-Stellen im Handler, 401/403 aus requireAuth) mit `code`
  return async (request, context) => withErrorCode(await run(request, context))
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
