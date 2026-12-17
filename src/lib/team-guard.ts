/**
 * Clientseitiger Team-Schutz (#405): Jeder API-Aufruf trägt das Team, zu dem die Offline-Daten
 * dieses Tabs gehören (`x-campcheck-team`). Antwortet der Server mit 409 `team_gewechselt`, wird
 * neu geladen – dann schaltet `fetchUser` über `activateOfflineUser` auf das Team des Servers um.
 * Ungesendete Änderungen bleiben in der Datenbank des alten Teams stehen (wie bei einem Teamwechsel
 * ohne Rückfrage) und werden nicht in das neue Team geschrieben.
 *
 * Als Hülle um `window.fetch`, damit auch direkte `fetch`-Aufrufe (Mutationen in Komponenten,
 * Outbox, `fetchApiData`) abgedeckt sind, ohne jeden Aufrufer anzupassen.
 */

import { TEAM_HEADER } from '@/lib/team-header'

/** Neuladen höchstens so oft – sonst Schleife, solange Anfragen vor `fetchUser` noch das alte Team tragen */
const RELOAD_SPERRE_MS = 20_000
const RELOAD_KEY = 'campcheck.team-gewechselt-reload'

/** Aufrufe, die das Team bestimmen bzw. wechseln – nie mit Team-Header (sonst kein Umschalten möglich) */
function betrifftTeam(pathname: string): boolean {
  return pathname.startsWith('/api/') && !pathname.startsWith('/api/auth/')
}

function urlVon(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input
  if (input instanceof URL) return input.href
  return input.url
}

/** Ist die Antwort ein 409 `team_gewechselt`? Liest eine Kopie, der Body bleibt für den Aufrufer lesbar. */
export async function istTeamGewechselt(res: Response): Promise<boolean> {
  if (res.status !== 409) return false
  try {
    const body = (await res.clone().json()) as { code?: unknown }
    return body?.code === 'team_gewechselt'
  } catch {
    return false
  }
}

/** Neu laden, außer es wurde gerade erst deswegen neu geladen */
export function neuLadenNachTeamwechsel(): void {
  try {
    const zuletzt = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0)
    if (Date.now() - zuletzt < RELOAD_SPERRE_MS) return
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  } catch {
    /* privater Modus o. Ä. – trotzdem neu laden */
  }
  window.location.reload()
}

export interface TeamGuardOptionen {
  /** Team der aktiven Offline-Daten; `null` → kein Header (z. B. Gerät vor 2.0.0, nicht angemeldet) */
  team: () => string | null
  beiWechsel: () => void
  fetchImpl?: typeof fetch
  origin?: string
}

/** Fetch-Hülle mit Team-Header und Reaktion auf `team_gewechselt` */
export function createTeamGuardFetch(opts: TeamGuardOptionen): typeof fetch {
  const original = opts.fetchImpl ?? fetch
  return async (input, init) => {
    const team = opts.team()
    const origin = opts.origin ?? window.location.origin
    let url: URL | null = null
    try {
      url = new URL(urlVon(input), origin)
    } catch {
      url = null
    }
    if (!team || !url || url.origin !== origin || !betrifftTeam(url.pathname)) {
      return original(input, init)
    }
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (!headers.has(TEAM_HEADER)) headers.set(TEAM_HEADER, team)
    const res = await original(input, { ...init, headers })
    if (await istTeamGewechselt(res)) opts.beiWechsel()
    return res
  }
}

let installiert = false

/** Einmal beim Laden der App, vor den ersten API-Aufrufen */
export function installTeamGuard(opts: Omit<TeamGuardOptionen, 'fetchImpl' | 'origin'>): void {
  if (installiert || typeof window === 'undefined') return
  installiert = true
  window.fetch = createTeamGuardFetch({ ...opts, fetchImpl: window.fetch.bind(window) })
}
