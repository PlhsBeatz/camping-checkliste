import type { Modul } from '@/lib/module'
import type messages from '../../messages/de.json'

/** Anzeigename: messages/de.json → einstellungen.items.<labelKey> (#350) */
export type SettingsNavItemKey = keyof (typeof messages)['einstellungen']['items']
/** Anzeigename: messages/de.json → einstellungen.groups.<labelKey> */
export type SettingsNavGroupKey = keyof (typeof messages)['einstellungen']['groups']

export type SettingsNavItem = {
  labelKey: SettingsNavItemKey
  href: string
  /** Nur für Admins (canAccessConfig) sichtbar */
  configOnly?: boolean
  /** Nur für System-Admin sichtbar */
  systemAdminOnly?: boolean
  /** Nur bei eingeschaltetem Modul (#255) */
  modul?: Modul
}

export type SettingsNavGroup = {
  labelKey: SettingsNavGroupKey
  items: SettingsNavItem[]
  /** Gruppe nur für Admins */
  configOnly?: boolean
  /** Gruppe nur für System-Admin */
  systemAdminOnly?: boolean
}

/** Erste persönliche Einstellungsseite – Desktop-Default statt Hub */
export const SETTINGS_DEFAULT_HREF = '/einstellungen/darstellung'

/**
 * Einstellungen-Subnav: persönlich zuerst, Admin darunter.
 * Stammdaten/System liegen unter `/einstellungen/…` (Alt-URLs redirecten).
 */
export const SETTINGS_NAV_GROUPS: SettingsNavGroup[] = [
  {
    labelKey: 'persoenlich',
    items: [
      { labelKey: 'darstellung', href: SETTINGS_DEFAULT_HREF },
      { labelKey: 'benachrichtigungen', href: '/einstellungen/benachrichtigungen' },
      { labelKey: 'standort', href: '/einstellungen/standort' },
      { labelKey: 'konto', href: '/einstellungen/konto' },
    ],
  },
  {
    labelKey: 'ueberApp',
    items: [
      { labelKey: 'hilfe', href: '/hilfe' },
      { labelKey: 'infos', href: '/einstellungen/infos' },
      { labelKey: 'feedback', href: '/einstellungen/feedback' },
    ],
  },
  {
    labelKey: 'stammdaten',
    configOnly: true,
    items: [
      { labelKey: 'kategorien', href: '/einstellungen/kategorien', configOnly: true },
      { labelKey: 'tags', href: '/einstellungen/tags', configOnly: true },
      { labelKey: 'mitreisende', href: '/einstellungen/mitreisende', configOnly: true },
      { labelKey: 'transportmittel', href: '/einstellungen/transportmittel', configOnly: true },
      { labelKey: 'wartungVorlagen', href: '/einstellungen/wartung-vorlagen', configOnly: true, modul: 'wartung' },
      { labelKey: 'verbrauchMedien', href: '/einstellungen/verbrauch-medien', configOnly: true, modul: 'verbrauch' },
    ],
  },
  {
    labelKey: 'system',
    systemAdminOnly: true,
    items: [
      { labelKey: 'module', href: '/einstellungen/module', systemAdminOnly: true },
      { labelKey: 'datensicherung', href: '/einstellungen/datensicherung', systemAdminOnly: true },
      { labelKey: 'integrationen', href: '/einstellungen/integrationen', systemAdminOnly: true },
      { labelKey: 'apiNutzung', href: '/einstellungen/api-nutzung', systemAdminOnly: true },
    ],
  },
]

const SETTINGS_PATHS = [
  '/einstellungen',
  '/konfiguration',
  '/profil',
  '/einstellungen/kontodaten',
  '/einstellungen/heimatadresse',
  '/einstellungen/sitzung',
  ...SETTINGS_NAV_GROUPS.flatMap((group) => group.items.map((item) => item.href)),
]

export function isSettingsRoute(pathname: string): boolean {
  return SETTINGS_PATHS.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`)
  )
}

/** @deprecated Alias – nutze isSettingsRoute */
export function isConfigRoute(pathname: string): boolean {
  return isSettingsRoute(pathname)
}

export function isSettingsNavItemActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`)
}

/** @deprecated Alias */
export function isConfigNavItemActive(pathname: string, href: string): boolean {
  return isSettingsNavItemActive(pathname, href)
}

export function getActiveSettingsItem(pathname: string): SettingsNavItem | undefined {
  if (
    pathname.startsWith('/einstellungen/passwort-aendern') ||
    pathname.startsWith('/einstellungen/kontodaten')
  ) {
    return SETTINGS_NAV_GROUPS.flatMap((group) => group.items).find(
      (item) => item.href === '/einstellungen/konto'
    )
  }
  if (pathname.startsWith('/einstellungen/heimatadresse')) {
    return SETTINGS_NAV_GROUPS.flatMap((group) => group.items).find(
      (item) => item.href === '/einstellungen/standort'
    )
  }
  if (pathname.startsWith('/einstellungen/sitzung')) {
    return SETTINGS_NAV_GROUPS.flatMap((group) => group.items).find(
      (item) => item.href === '/einstellungen/konto'
    )
  }
  return SETTINGS_NAV_GROUPS.flatMap((group) => group.items).find((item) =>
    isSettingsNavItemActive(pathname, item.href)
  )
}

/** @deprecated Alias */
export function getActiveConfigItem(pathname: string): SettingsNavItem | undefined {
  return getActiveSettingsItem(pathname)
}

export function getActiveSettingsHref(pathname: string): string | undefined {
  return getActiveSettingsItem(pathname)?.href
}

/** @deprecated Alias */
export function getActiveConfigHref(pathname: string): string | undefined {
  return getActiveSettingsHref(pathname)
}

/** @deprecated Alias – nutze SETTINGS_NAV_GROUPS */
export const CONFIG_NAV_GROUPS = SETTINGS_NAV_GROUPS
