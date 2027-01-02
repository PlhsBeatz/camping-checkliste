/**
 * Katalog üblicher Wartungstermine: Vorschläge beim Anlegen und „Habt ihr daran schon gedacht?“.
 * Texte liegen in `messages/de.json` unter `wartung.vorschlag.<key>`. Die Werte sind gängige Richtwerte;
 * passt eine eigene Vorlage des Teams, gelten deren Werte (`mitVorlage`).
 */
import type { FaelligkeitVorlage } from '@/lib/db/wartung'
import type {
  FaelligkeitIntervallEinheit,
  FaelligkeitIntervallRhythmus,
  FaelligkeitKategorie,
  FaelligkeitTyp,
} from '@/lib/faelligkeit-status'
import { inferFahrzeugtypFromIconOrName, isFahrzeugtyp, type Fahrzeugtyp } from '@/lib/transport-types'

export type VorschlagGruppe = 'sicherheit' | 'fahrzeug' | 'ausruestung'

export interface TerminVorgabe {
  typ: FaelligkeitTyp
  kategorie: FaelligkeitKategorie
  intervall_einheit: FaelligkeitIntervallEinheit | null
  intervall_wert: number | null
  intervall_rhythmus: FaelligkeitIntervallRhythmus
  warnung_tage_vorher: number
  sicherheitsrelevant: boolean
}

interface VorschlagDef extends TerminVorgabe {
  key: string
  gruppe: VorschlagGruppe
  /** Leer: gehört zur Ausrüstung, nicht zu einem Fahrzeug */
  fahrzeugarten: readonly Fahrzeugtyp[]
  /** Erkennt vorhandene Termine und Vorlagen am Namen */
  stichwort: RegExp
  /** Unter „Habt ihr daran schon gedacht?“ zeigen, sonst nur beim Anlegen */
  erinnern: boolean
}

const MOTORISIERT = ['auto', 'wohnmobil', 'kastenwagen'] as const
const MIT_WOHNRAUM = ['wohnwagen', 'wohnmobil', 'kastenwagen'] as const
const MIT_REIFEN = [...MOTORISIERT, 'wohnwagen', 'faltcaravan', 'anhaenger'] as const

const jahre = (wert: number, warnung: number, rhythmus: FaelligkeitIntervallRhythmus = 'taggenau') => ({
  intervall_einheit: 'jahre' as const,
  intervall_wert: wert,
  intervall_rhythmus: rhythmus,
  warnung_tage_vorher: warnung,
})
const einmalig = { intervall_einheit: null, intervall_wert: null, intervall_rhythmus: 'taggenau', warnung_tage_vorher: 30 } as const

/** Reihenfolge = Wichtigkeit */
export const WARTUNG_VORSCHLAEGE = [
  { key: 'tuev', gruppe: 'fahrzeug', fahrzeugarten: MIT_REIFEN, stichwort: /tüv|tuev|hauptuntersuchung|(^|[^a-zäöü])hu([^a-zäöü]|$)/i, erinnern: true, typ: 'intervall', kategorie: 'fahrzeug', sicherheitsrelevant: true, ...jahre(2, 60, 'monatsende') },
  { key: 'gaspruefung', gruppe: 'sicherheit', fahrzeugarten: MIT_WOHNRAUM, stichwort: /gas[\s-]?(prüf|pruef|anlage)|g\s?607/i, erinnern: true, typ: 'intervall', kategorie: 'sicherheit', sicherheitsrelevant: true, ...jahre(2, 60) },
  { key: 'inspektion', gruppe: 'fahrzeug', fahrzeugarten: MOTORISIERT, stichwort: /inspektion|ölwechsel|kundendienst|(^|\s)service/i, erinnern: true, typ: 'intervall', kategorie: 'fahrzeug', sicherheitsrelevant: false, ...jahre(1, 30) },
  { key: 'dichtigkeit', gruppe: 'fahrzeug', fahrzeugarten: ['wohnwagen', 'wohnmobil'], stichwort: /dichtigkeit|dichtheit|feuchtigkeit/i, erinnern: true, typ: 'intervall', kategorie: 'fahrzeug', sicherheitsrelevant: false, ...jahre(1, 30) },
  { key: 'reifen', gruppe: 'sicherheit', fahrzeugarten: MIT_REIFEN, stichwort: /reifen(?!druck)/i, erinnern: true, typ: 'alter_anzeige', kategorie: 'sicherheit', sicherheitsrelevant: true, ...jahre(10, 90) },
  { key: 'gasschlauch', gruppe: 'sicherheit', fahrzeugarten: MIT_WOHNRAUM, stichwort: /gasschl[aä]uch|schlauch/i, erinnern: true, typ: 'alter_anzeige', kategorie: 'sicherheit', sicherheitsrelevant: true, ...jahre(10, 90) },
  { key: 'druckminderer', gruppe: 'sicherheit', fahrzeugarten: MIT_WOHNRAUM, stichwort: /druckminderer|gasregler|druckregler/i, erinnern: true, typ: 'alter_anzeige', kategorie: 'sicherheit', sicherheitsrelevant: true, ...jahre(10, 90) },
  { key: 'comelder', gruppe: 'sicherheit', fahrzeugarten: MIT_WOHNRAUM, stichwort: /(^|[^a-zäöü])co([\s-]|$)|kohlenmonoxid|gasmelder|gaswarner|rauchmelder/i, erinnern: true, typ: 'intervall', kategorie: 'sicherheit', sicherheitsrelevant: true, ...jahre(5, 30) },
  { key: 'versicherung', gruppe: 'fahrzeug', fahrzeugarten: MIT_REIFEN, stichwort: /versicherung/i, erinnern: false, typ: 'festes_datum', kategorie: 'versicherung', sicherheitsrelevant: false, ...einmalig },
  { key: 'schutzbrief', gruppe: 'fahrzeug', fahrzeugarten: MIT_REIFEN, stichwort: /schutzbrief/i, erinnern: false, typ: 'festes_datum', kategorie: 'versicherung', sicherheitsrelevant: false, ...einmalig },
  { key: 'batterie', gruppe: 'fahrzeug', fahrzeugarten: [...MOTORISIERT, 'wohnwagen'], stichwort: /(starter|bord|aufbau|auto)batterie/i, erinnern: false, typ: 'alter_anzeige', kategorie: 'fahrzeug', sicherheitsrelevant: false, ...jahre(5, 30) },
  { key: 'feuerloescher', gruppe: 'ausruestung', fahrzeugarten: [], stichwort: /feuerlöscher|feuerloescher/i, erinnern: false, typ: 'intervall', kategorie: 'sicherheit', sicherheitsrelevant: true, ...jahre(2, 30) },
  { key: 'verbandkasten', gruppe: 'ausruestung', fahrzeugarten: [], stichwort: /verbands?(kasten|zeug|tasche)|erste[\s-]hilfe/i, erinnern: false, typ: 'festes_datum', kategorie: 'sicherheit', sicherheitsrelevant: false, ...einmalig },
  { key: 'wasserfilter', gruppe: 'ausruestung', fahrzeugarten: [], stichwort: /wasserfilter/i, erinnern: false, typ: 'intervall', kategorie: 'ausruestung', sicherheitsrelevant: false, ...jahre(1, 14) },
] as const satisfies readonly VorschlagDef[]

export type VorschlagKey = (typeof WARTUNG_VORSCHLAEGE)[number]['key']
export type WartungVorschlag = VorschlagDef & { key: VorschlagKey }

const KATALOG: readonly WartungVorschlag[] = WARTUNG_VORSCHLAEGE

export interface VorschlagFahrzeug {
  id: string
  name: string
  icon?: string | null
  fahrzeugtyp?: string | null
}

interface VorschlagTermin {
  name: string
  transport_id: string | null
}

export function fahrzeugartVon(fahrzeug: VorschlagFahrzeug): Fahrzeugtyp {
  return isFahrzeugtyp(fahrzeug.fahrzeugtyp)
    ? fahrzeug.fahrzeugtyp
    : inferFahrzeugtypFromIconOrName(fahrzeug.icon, fahrzeug.name)
}

/** Katalog für ein Fahrzeug (ohne Fahrzeug: für die Ausrüstung), Werte je Fahrzeugart angepasst */
export function vorschlaegeFuer(fahrzeug: VorschlagFahrzeug | null): WartungVorschlag[] {
  if (!fahrzeug) return KATALOG.filter((v) => v.fahrzeugarten.length === 0)
  const art = fahrzeugartVon(fahrzeug)
  return KATALOG.filter((v) => v.fahrzeugarten.includes(art)).map((v) =>
    // Für Tempo 100 dürfen die Reifen am Wohnwagen höchstens sechs Jahre alt sein
    v.key === 'reifen' && art === 'wohnwagen' ? { ...v, intervall_wert: 6 } : v
  )
}

/** Katalogeintrag zum Namen eines Termins, z. B. für „Gut zu wissen“ */
export function vorschlagZuName(name: string, fahrzeug: VorschlagFahrzeug | null): WartungVorschlag | null {
  const kandidaten = fahrzeug ? vorschlaegeFuer(fahrzeug) : KATALOG
  return kandidaten.find((v) => v.stichwort.test(name)) ?? null
}

const enthaelt = (text: string, name: string) => name.trim() !== '' && text.toLowerCase().includes(name.trim().toLowerCase())

/**
 * Passender Termin am Fahrzeug. Ohne Fahrzeug eingetragene Termine zählen mit, außer ihr Name
 * nennt ein anderes Fahrzeug („TÜV Wohnwagen“ gilt nicht für den Kombi).
 */
export function vorhandenerTermin<T extends VorschlagTermin>(
  vorschlag: WartungVorschlag,
  fahrzeug: VorschlagFahrzeug | null,
  termine: readonly T[],
  fahrzeuge: readonly VorschlagFahrzeug[]
): T | null {
  return (
    termine.find((t) => {
      if (!vorschlag.stichwort.test(t.name)) return false
      if (!fahrzeug) return true
      if (t.transport_id) return t.transport_id === fahrzeug.id
      return enthaelt(t.name, fahrzeug.name) || !fahrzeuge.some((f) => f.id !== fahrzeug.id && enthaelt(t.name, f.name))
    }) ?? null
  )
}

/** Schlüssel, unter dem ein ausgeblendeter Vorschlag gemerkt wird */
export function vorschlagSchluessel(fahrzeugId: string, key: string): string {
  return `${fahrzeugId}:${key}`
}

export interface FahrzeugVorschlaege<F extends VorschlagFahrzeug> {
  fahrzeug: F
  /** Zu diesem Fahrzeug gibt es noch gar keinen Termin */
  leer: boolean
  vorschlaege: WartungVorschlag[]
}

/** Was je Fahrzeug üblich ist, aber noch fehlt; Fahrzeuge ganz ohne Termine zuerst. */
export function fehlendeVorschlaege<F extends VorschlagFahrzeug>(
  fahrzeuge: readonly F[],
  termine: readonly VorschlagTermin[],
  ausgeblendet: readonly string[]
): FahrzeugVorschlaege<F>[] {
  const weg = new Set(ausgeblendet)
  return fahrzeuge
    .map((fahrzeug) => ({
      fahrzeug,
      leer: !termine.some((t) => t.transport_id === fahrzeug.id),
      vorschlaege: vorschlaegeFuer(fahrzeug).filter(
        (v) =>
          v.erinnern &&
          !weg.has(vorschlagSchluessel(fahrzeug.id, v.key)) &&
          !vorhandenerTermin(v, fahrzeug, termine, fahrzeuge)
      ),
    }))
    .filter((e) => e.vorschlaege.length > 0)
    .sort((a, b) => Number(b.leer) - Number(a.leer))
}

export interface AnlegeVorschlag extends TerminVorgabe {
  /** Schlüssel aus dem Katalog, `null` bei eigenen Vorlagen */
  key: VorschlagKey | null
  vorlage: FaelligkeitVorlage | null
  gruppe: VorschlagGruppe | 'eigene'
}

function ausVorlage(v: FaelligkeitVorlage): TerminVorgabe {
  return {
    typ: v.typ,
    kategorie: v.kategorie,
    intervall_einheit: v.intervall_einheit ?? null,
    intervall_wert: v.intervall_wert ?? null,
    intervall_rhythmus: v.intervall_rhythmus ?? 'taggenau',
    warnung_tage_vorher: v.warnung_tage_vorher ?? 30,
    sicherheitsrelevant: v.sicherheitsrelevant ?? false,
  }
}

/** Wörter, an denen eine Vorlage erkennbar zu bestimmten Fahrzeugarten gehört */
const ART_WOERTER: readonly [RegExp, readonly Fahrzeugtyp[]][] = [
  [/wohnwagen|caravan/i, ['wohnwagen', 'faltcaravan']],
  [/wohnmobil|reisemobil/i, ['wohnmobil', 'kastenwagen']],
  [/(^|[^a-zäöü])(auto|pkw|zugfahrzeug)/i, ['auto']],
  [/anhänger/i, ['anhaenger', 'wohnwagen', 'faltcaravan']],
]

function vorlagePasst(vorlage: FaelligkeitVorlage, fahrzeug: VorschlagFahrzeug | null): boolean {
  const genannt = ART_WOERTER.filter(([wort]) => wort.test(vorlage.name)).flatMap(([, arten]) => arten)
  return genannt.length === 0 || fahrzeug == null || genannt.includes(fahrzeugartVon(fahrzeug))
}

/** Auswahl beim Anlegen: Katalog mit den Werten passender Team-Vorlagen, danach die übrigen Vorlagen */
export function anlegeVorschlaege(
  fahrzeug: VorschlagFahrzeug | null,
  vorlagen: readonly FaelligkeitVorlage[]
): AnlegeVorschlag[] {
  const passend = vorlagen.filter((v) => vorlagePasst(v, fahrzeug))
  const benutzt = new Set<string>()
  const katalog = vorschlaegeFuer(fahrzeug).map((v): AnlegeVorschlag => {
    const vorlage = passend.find((x) => !benutzt.has(x.id) && v.stichwort.test(x.name)) ?? null
    if (vorlage) benutzt.add(vorlage.id)
    return { ...(vorlage ? ausVorlage(vorlage) : v), key: v.key, vorlage, gruppe: v.gruppe }
  })
  const eigene = passend
    .filter((x) => !benutzt.has(x.id))
    // Gehört laut Katalog zu etwas anderem (Feuerlöscher beim Wohnwagen): dort anbieten
    .filter((x) => {
      const bekannt = vorschlagZuName(x.name, null)
      return !bekannt || vorschlaegeFuer(fahrzeug).some((v) => v.key === bekannt.key)
    })
    .map((x): AnlegeVorschlag => ({ ...ausVorlage(x), key: null, vorlage: x, gruppe: 'eigene' }))
  return [...katalog, ...eigene]
}
