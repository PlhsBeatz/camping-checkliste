/**
 * Vorschlag für „Gepackt für“ beim Anlegen von Ausrüstung (#473): Regeln aus eigenen Daten und Prüfung der
 * KI-Antwort. Die KI bekommt keine Namen von Mitreisenden, nur Kürzel (P1, P2 …), Erwachsener/Kind und
 * die Bezeichnungen bereits individuell zugeordneter Ausrüstung.
 */
import type { GepacktFuerVorschlag } from '@/lib/category-suggest-types'
import { normalizeName, tokenOverlap, tokens } from '@/lib/name-aehnlichkeit'

export type VorschlagPerson = { id: string; name: string; personentyp: string }
export type VorschlagAusruestung = {
  was: string
  mitreisenden_typ: GepacktFuerVorschlag['mitreisenden_typ']
  standard_mitreisende: string[]
}

const AEHNLICH_AB = 0.7
const BEISPIELE_JE_PERSON = 12

/** Wörter eines Gegenstands, die einen Mitreisenden benennen (auch Genitiv: „Annas“) */
function istPersonenWort(wort: string, person: VorschlagPerson): boolean {
  const vorname = tokens(person.name)[0]
  return !!vorname && vorname.length >= 3 && (wort === vorname || wort === `${vorname}s`)
}

/** Eindeutige Zuordnung ohne KI: Name im Gegenstand, sonst einheitliche Zuordnung gleicher/ähnlicher Ausrüstung */
export function regelGepacktFuer(
  name: string,
  ausruestung: VorschlagAusruestung[],
  personen: VorschlagPerson[]
): GepacktFuerVorschlag | null {
  const woerter = tokens(name)
  const benannt = personen.filter((p) => woerter.some((w) => istPersonenWort(w, p)))
  if (benannt.length > 0) {
    return { mitreisenden_typ: 'ausgewaehlte', standard_mitreisende: benannt.map((p) => p.id) }
  }

  const gesucht = normalizeName(name)
  const punkte = ausruestung.map((a) => ({
    a,
    score: normalizeName(a.was) === gesucht ? 2 : tokenOverlap(a.was, name),
  }))
  const beste = Math.max(0, ...punkte.map((p) => p.score))
  if (beste < AEHNLICH_AB) return null
  const varianten = new Map(
    punkte
      .filter((p) => p.score === beste)
      .map(({ a }) => {
        const ids = a.mitreisenden_typ === 'ausgewaehlte' ? [...a.standard_mitreisende].sort() : []
        return [`${a.mitreisenden_typ}:${ids.join(',')}`, { mitreisenden_typ: a.mitreisenden_typ, standard_mitreisende: ids }]
      })
  )
  const [einzige] = varianten.values()
  if (varianten.size !== 1 || !einzige) return null
  if (einzige.mitreisenden_typ === 'ausgewaehlte' && einzige.standard_mitreisende.length === 0) return null
  return einzige
}

/** Personenliste für den Prompt – ohne Namen, auch nicht in den Beispielen */
export function personenFuerPrompt(personen: VorschlagPerson[], ausruestung: VorschlagAusruestung[]): string {
  return personen
    .map((p, i) => {
      const beispiele = ausruestung
        .filter((a) => a.mitreisenden_typ === 'ausgewaehlte' && a.standard_mitreisende.includes(p.id))
        .map((a) => tokens(a.was).filter((w) => !personen.some((x) => istPersonenWort(w, x))).join(' '))
        .filter(Boolean)
        .slice(0, BEISPIELE_JE_PERSON)
      const typ = p.personentyp === 'kind' ? 'Kind' : 'Erwachsener'
      return `- P${i + 1} | ${typ} | bisher zugeordnet: ${beispiele.join(', ') || '–'}`
    })
    .join('\n')
}

/** KI-Antwort prüfen; Unklares oder Unbekanntes → `null` (Formular bleibt bei „Alle“) */
export function gepacktFuerAusKi(
  json: Record<string, unknown>,
  personen: VorschlagPerson[]
): GepacktFuerVorschlag | null {
  if (json.gepackt_fuer === 'pauschal' || json.gepackt_fuer === 'alle') {
    return { mitreisenden_typ: json.gepackt_fuer, standard_mitreisende: [] }
  }
  if (json.gepackt_fuer !== 'personen' || !Array.isArray(json.personen)) return null
  const kuerzel = new Set(json.personen.map(String))
  const ids = personen.filter((_, i) => kuerzel.has(`P${i + 1}`)).map((p) => p.id)
  if (ids.length === 0 || ids.length !== kuerzel.size) return null
  if (ids.length === personen.length && personen.length > 1) {
    return { mitreisenden_typ: 'alle', standard_mitreisende: [] }
  }
  return { mitreisenden_typ: 'ausgewaehlte', standard_mitreisende: ids }
}

/** Zwischengespeicherten Vorschlag nur nutzen, wenn alle Personen noch existieren */
export function gepacktFuerAusCache(wert: unknown, personen: VorschlagPerson[]): GepacktFuerVorschlag | null {
  const v = wert as GepacktFuerVorschlag | null | undefined
  if (!v || !Array.isArray(v.standard_mitreisende)) return null
  return v.standard_mitreisende.every((id) => personen.some((p) => p.id === id)) ? v : null
}
