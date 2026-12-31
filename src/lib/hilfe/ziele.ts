/**
 * Adressen der Hilfe – ohne die Texte selbst, damit Seiten mit Hilfe-Knopf sie nicht mitladen.
 * Dass jedes Ziel im Handbuch existiert, prüft `__tests__/handbuch.test.ts`.
 */

/** Reihenfolge wie im Handbuch; Name = Datei in `docs/handbuch/` */
export const HILFE_KAPITEL = ['packen', 'reise', 'am-platz', 'ausruestung-und-technik', 'einrichten'] as const
export type HilfeKapitelName = (typeof HILFE_KAPITEL)[number]

export function istHilfeKapitel(name: string | undefined): name is HilfeKapitelName {
  return (HILFE_KAPITEL as readonly (string | undefined)[]).includes(name)
}

/** Bereich der App → passender Abschnitt */
export const HILFE_ZIELE = {
  heute: '/hilfe/reise#heute-was-gerade-zählt',
  urlaube: '/hilfe/reise#alle-urlaube',
  reiseplan: '/hilfe/reise#der-reiseplan',
  rastplaetze: '/hilfe/reise#rastplätze-merken',
  packliste: '/hilfe/packen#jede-person-hat-ihre-eigene-liste',
  packStatus: '/hilfe/packen#zuladung-pack-status',
  sonne: '/hilfe/am-platz#sonnen-ausrichtung',
  campingplaetze: '/hilfe/am-platz#campingplätze-sammeln',
  ausruestung: '/hilfe/ausruestung-und-technik#ausrüstung',
  kategorien: '/hilfe/ausruestung-und-technik#kategorien-und-tags',
  fahrzeuge: '/hilfe/ausruestung-und-technik#fahrzeuge',
  checklisten: '/hilfe/ausruestung-und-technik#checklisten',
  wartung: '/hilfe/ausruestung-und-technik#wartung',
  verbrauch: '/hilfe/ausruestung-und-technik#gas-und-strom',
  optimierungen: '/hilfe/ausruestung-und-technik#optimierungen-und-vorschläge',
  personen: '/hilfe/einrichten#team-und-rechte',
  module: '/hilfe/einrichten#module',
  benachrichtigungen: '/hilfe/einrichten#benachrichtigungen',
  konto: '/hilfe/einrichten#passwort-vergessen',
  feedback: '/hilfe/einrichten#fehler-oder-idee-melden',
  darstellung: '/hilfe/einrichten#darstellung',
  datensicherung: '/hilfe/einrichten#daten-sichern',
  integrationen: '/hilfe/einrichten#kalender-und-smart-home',
} as const

export type HilfeThema = keyof typeof HILFE_ZIELE

/** Einstellungsseite → Thema (für den Hilfe-Knopf in `ConfigPageLayout`) */
export const HILFE_JE_EINSTELLUNG: Record<string, HilfeThema> = {
  '/einstellungen/mitreisende': 'personen',
  '/einstellungen/kategorien': 'kategorien',
  '/einstellungen/tags': 'kategorien',
  '/einstellungen/transportmittel': 'fahrzeuge',
  '/einstellungen/wartung-vorlagen': 'wartung',
  '/einstellungen/verbrauch-medien': 'verbrauch',
  '/einstellungen/konto': 'konto',
  '/einstellungen/feedback': 'feedback',
  '/einstellungen/module': 'module',
  '/einstellungen/benachrichtigungen': 'benachrichtigungen',
  '/einstellungen/darstellung': 'darstellung',
  '/einstellungen/datensicherung': 'datensicherung',
  '/einstellungen/integrationen': 'integrationen',
}
