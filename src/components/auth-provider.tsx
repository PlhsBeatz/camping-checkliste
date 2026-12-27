'use client'

import type { Modul } from '@/lib/module'
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  type ReactNode
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { UserRole } from '@/lib/user-roles'
import {
  canAccessSystemSettings,
  canManageBookingImports,
  canManageStammdaten,
  canEditPauschalEntries as faehigkeitEditPauschal,
  canReadOptimierung as faehigkeitReadOptimierung,
  canReadWartung as faehigkeitReadWartung,
  canSelectOtherProfiles as faehigkeitSelectOtherProfiles,
  canWriteOptimierung as faehigkeitWriteOptimierung,
  canWriteWartung as faehigkeitWriteWartung,
  gepacktRequiresParentApproval as faehigkeitParentApproval,
  type Akteur,
} from '@/lib/faehigkeiten'
import { getCachedAuthUser, scheduleChecklistenPrefetch, scheduleOptimierungenPrefetch, subscribeToOnlineStatus } from '@/lib/offline-sync'
import {
  activateOfflineUser,
  cacheAuthUser,
  clearAuthUser,
  beobachteOfflineBesitzer,
  prepareOfflineDb,
  resetOfflineDataForLogout,
  aktivesOfflineTeam,
} from '@/lib/offline-db'
import { installTeamGuard, neuLadenNachTeamwechsel } from '@/lib/team-guard'
import type { Personentyp } from '@/lib/db/types'

// Beim Laden des Moduls, also vor den ersten API-Aufrufen der Seite (Effekte der Kinder laufen vor
// denen des Providers): API-Aufrufe tragen das Team der Offline-Daten, 409 `team_gewechselt` lädt neu (#405)
installTeamGuard({ team: aktivesOfflineTeam, beiWechsel: neuLadenNachTeamwechsel })

/** Ein Team des Benutzers (aus /api/auth/me, #405) */
export interface AuthTeam {
  id: string
  name: string
  status: 'aktiv' | 'gesperrt' | 'loeschung_angefordert'
  rolle: UserRole
}

export interface AuthUser {
  id: string
  email: string
  role: UserRole
  /** Aktives Team (ab 2.0.0) */
  mandant?: { id: string; name: string; status: AuthTeam['status'] }
  /** Alle Teams des Benutzers – Teamwechsler nur bei mehr als einem (#405) */
  teams?: AuthTeam[]
  mitreisender_id: string | null
  personentyp?: Personentyp | null
  gruppe_id?: string | null
  permissions: string[]
  must_change_password?: boolean
  is_system_admin?: boolean
  /** Betreiber der Installation (#410) – zeigt den Betriebsbereich */
  ist_betreiber?: boolean
  /** Wirksame Module des aktiven Teams (#255); fehlt bei älterem Cache → alle an */
  module?: Modul[]
  /** Team ist noch nicht eingerichtet – Einrichtungsassistent anbieten (#256) */
  onboarding_offen?: boolean
  is_admin?: boolean
}

/** Auth-User (snake_case aus /api/auth/me bzw. Cache) als Akteur für die Fähigkeits-Funktionen */
function authUserAkteur(user: Pick<AuthUser, 'role' | 'mitreisender_id' | 'personentyp' | 'gruppe_id' | 'permissions'>): Akteur {
  return {
    role: user.role,
    personentyp: user.personentyp ?? null,
    gruppeId: user.gruppe_id ?? null,
    mitreisenderId: user.mitreisender_id,
    permissions: user.permissions ?? [],
  }
}

interface AuthContextValue {
  user: AuthUser | null
  loading: boolean
  fromCache: boolean
  logout: () => Promise<void>
  refetch: () => Promise<void>
  canAccessConfig: boolean
  canAccessSystemAdmin: boolean
  /** Offene Buchungsimporte sehen und zuordnen (#418) */
  canManageBookingImports: boolean
  canSelectOtherProfiles: boolean
  gepacktRequiresParentApproval: boolean
  canEditPauschalEntries: boolean
  canReadWartung: boolean
  canWriteWartung: boolean
  canReadOptimierung: boolean
  canWriteOptimierung: boolean
  /** Betreiber ohne Mitgliedschaft in einem Team (#410): nur der Betriebsbereich steht offen */
  betreiberOhneTeam: boolean
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [fromCache, setFromCache] = useState(false)
  const [betreiberOhneTeam, setBetreiberOhneTeam] = useState(false)

  const queryClient = useQueryClient()

  const fetchUser = useCallback(async () => {
    let cacheLoaded = false
    try {
      // Offline-Daten je Nutzer (#351): ggf. alte, nicht nutzergebundene Datenbank übernehmen
      await prepareOfflineDb()
    } catch (err) {
      console.warn('Offline-Datenbank vorbereiten fehlgeschlagen:', err)
    }
    try {
      const cached = await getCachedAuthUser()
      if (cached) {
        setUser(cached)
        setFromCache(true)
        cacheLoaded = true
      }
    } catch {
      /* ignore */
    }

    try {
      const res = await fetch('/api/auth/me')
      const data = (await res.json()) as { success?: boolean; user?: AuthUser; code?: string; ist_betreiber?: boolean }
      setBetreiberOhneTeam(res.status === 403 && data.code === 'no_membership' && data.ist_betreiber === true)
      if (res.ok && data.success && data.user) {
        // Datenbank dieses Nutzers und Teams aktivieren (#405); bei Nutzer- oder Teamwechsel sind die
        // Daten des vorherigen gelöscht – neu laden, damit nichts davon im Speicher (Query-Cache, Zustände) bleibt
        let wechsel = false
        try {
          wechsel = (await activateOfflineUser(data.user.id, data.user.mandant?.id ?? null)) === 'gewechselt'
        } catch (err) {
          console.warn('Offline-Nutzer aktivieren fehlgeschlagen:', err)
        }
        try {
          await cacheAuthUser(data.user)
        } catch (err) {
          console.warn('Auth-Cache schreiben fehlgeschlagen:', err)
        }
        if (wechsel) {
          queryClient.clear()
          // Auf einer App-Seite können Daten des vorherigen Nutzers schon im Zustand stecken;
          // auf /login (Anmeldung als anderer Nutzer) folgt ohnehin die Navigation in die App
          if (window.location.pathname !== '/login') {
            window.location.reload()
            return
          }
        }
        setUser(data.user)
        setFromCache(false)
        // Offline-Vorwärmen nur für eingeschaltete Module (#255) – sonst nur 403-Antworten
        const teamModule = data.user.module
        if (!teamModule || teamModule.includes('checklisten')) scheduleChecklistenPrefetch()
        if (
          (!teamModule || teamModule.includes('optimierungen')) &&
          faehigkeitReadOptimierung(authUserAkteur(data.user))
        ) {
          scheduleOptimierungenPrefetch()
        }
      } else if (res.ok) {
        setUser(null)
        setFromCache(false)
        try {
          await clearAuthUser()
        } catch {
          /* ignore */
        }
      } else if (res.status === 403 && data.code === 'no_membership' && data.ist_betreiber) {
        // Betreiber ohne Team: keine App-Daten, aber der Betriebsbereich (#410)
        try {
          await clearAuthUser()
        } catch {
          /* ignore */
        }
        setUser(null)
        setFromCache(false)
        if (!window.location.pathname.startsWith('/betrieb')) {
          window.location.href = '/betrieb'
          return
        }
      } else if (res.status === 401) {
        // Server sagt eindeutig „nicht angemeldet“ (User gelöscht oder Sitzung widerrufen):
        // Offline-Cache verwerfen, sonst wirkt das Gerät weiter eingeloggt
        try {
          await clearAuthUser()
        } catch {
          /* ignore */
        }
        setUser(null)
        setFromCache(false)
        if (cacheLoaded && window.location.pathname !== '/login') {
          window.location.href = '/login'
        }
      }
    } catch {
      if (!cacheLoaded) {
        setUser(null)
        setFromCache(false)
      }
    } finally {
      setLoading(false)
    }
  }, [queryClient])

  useEffect(() => {
    fetchUser()
  }, [fetchUser])

  // Nutzer- oder Teamwechsel in einem anderen Tab (#405): neu laden statt im alten Team weiterzuarbeiten
  useEffect(() => beobachteOfflineBesitzer(() => window.location.reload()), [])

  useEffect(() => {
    let init = true
    let lastOnline = typeof navigator !== 'undefined' ? navigator.onLine : true
    return subscribeToOnlineStatus((online) => {
      if (init) {
        init = false
        lastOnline = online
        return
      }
      if (online && !lastOnline) {
        void getCachedAuthUser().then((cached) => {
          const aktiv = (m: Modul) => !cached?.module || cached.module.includes(m)
          if (aktiv('checklisten')) scheduleChecklistenPrefetch()
          if (
            cached &&
            aktiv('optimierungen') &&
            faehigkeitReadOptimierung(authUserAkteur(cached))
          ) {
            scheduleOptimierungenPrefetch()
          }
        })
      }
      lastOnline = online
    })
  }, [])

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' })
    } catch {
      /* ignore */
    }
    try {
      // Offline-Daten (inkl. Outbox) und SW-Laufzeit-Caches dieses Nutzers löschen (#351)
      await resetOfflineDataForLogout()
    } catch {
      try {
        await clearAuthUser()
      } catch {
        /* ignore */
      }
    }
    setUser(null)
    setFromCache(false)
    window.location.href = '/login'
  }, [])

  // Fähigkeiten zentral aus `faehigkeiten.ts` (#348) – ohne Benutzer keine Rechte
  const akteur = useMemo(() => (user ? authUserAkteur(user) : null), [user])
  const darf = (pruefung: (a: Akteur) => boolean) => (akteur ? pruefung(akteur) : false)
  const canAccessConfig = darf(canManageStammdaten)
  const canAccessSystemAdmin = darf(canAccessSystemSettings)
  const canManageBookingImportsFlag = darf(canManageBookingImports)
  const canSelectOtherProfiles = darf(faehigkeitSelectOtherProfiles)
  const gepacktRequiresParentApproval = darf(faehigkeitParentApproval)
  const canEditPauschalEntries = darf(faehigkeitEditPauschal)
  const canReadWartung = darf(faehigkeitReadWartung)
  const canWriteWartung = darf(faehigkeitWriteWartung)
  const canReadOptimierung = darf(faehigkeitReadOptimierung)
  const canWriteOptimierung = darf(faehigkeitWriteOptimierung)

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        fromCache,
        logout,
        refetch: fetchUser,
        canAccessConfig,
        canAccessSystemAdmin,
        canManageBookingImports: canManageBookingImportsFlag,
        canSelectOtherProfiles,
        gepacktRequiresParentApproval,
        canEditPauschalEntries,
        canReadWartung,
        canWriteWartung,
        canReadOptimierung,
        canWriteOptimierung,
        betreiberOhneTeam,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

/** Ist das Modul im aktiven Team wirksam? (#255) – ohne Angabe (alter Cache) gilt „an“, der Server prüft ohnehin */
export function useModulAktiv(modul: Modul): boolean {
  const { user } = useAuth()
  return !user?.module || user.module.includes(modul)
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
