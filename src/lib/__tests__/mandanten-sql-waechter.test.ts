import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

/**
 * Wächter für die Mandantentrennung im Code (#403, Plan §5.2).
 *
 * Statt den Default `mandant_bestand` per riskantem Tabellen-Neuaufbau zu entfernen, prüft dieser
 * Test jede SQL-Anweisung im Quellcode: Wer eine bereits umgestellte Tabelle liest oder schreibt
 * (FROM / INTO / UPDATE / JOIN), muss im selben String `mandant_id` erwähnen – als Filter oder
 * beim INSERT als Spalte. Ein vergessenes Team fällt so schon in der CI auf.
 *
 * Je Modul-PR wandern dessen Tabellen nach `UMGESTELLTE_TABELLEN`. Ist die Liste vollständig (alle
 * Tabellen mit `mandant_id`, siehe `mandanten-schema.test.ts`), ist die Datenschicht fertig – erst
 * dann darf ein zweites Team angelegt werden.
 */
const UMGESTELLTE_TABELLEN = new Set([
  // Tageslauf (#408)
  'tageslauf_stand',
  // Module und Kontingente (#255)
  'mandant_module',
  'api_kontingente',
  // Checklisten (#403, erstes Modul)
  'checklisten',
  'checklisten_kategorien',
  'checklisten_eintraege',
  // Wartung (#403)
  'faelligkeiten',
  'faelligkeiten_historie',
  'faelligkeit_vorlagen',
  // Optimierungen (#403)
  'optimierungen',
  'optimierungen_links',
  'optimierungen_fotos',
  // Verbrauch (#403)
  'verbrauch_medien',
  'verbrauch_messungen',
  'verbrauch_ereignisse',
  'verbrauch_medien_ausruestung',
  // Urlaube + Transport (#403)
  'urlaube',
  'urlaub_transportmittel',
  'transportmittel',
  'transportmittel_festgewicht_manuell',
  // Packliste (#403)
  'packlisten',
  'packlisten_eintraege',
  'packlisten_eintraege_temporaer',
  'packlisten_eintrag_gruppen',
  'packlisten_eintrag_gruppen_temporaer',
  'packlisten_eintrag_mitreisende',
  'packlisten_eintrag_mitreisende_temporaer',
  'packliste_xor_ignoriert',
  // Ausrüstung, Kategorien, Tags, Vorlagen (#403)
  'ausruestungsgegenstaende',
  'ausruestungsgegenstaende_links',
  'ausruestungsgegenstaende_standard_mitreisende',
  'ausruestungsgegenstaende_tags',
  'ausruestung_alternativgruppen',
  'ausruestung_alternativgruppe_items',
  'ausruestung_importe',
  'ausruestung_loeschungen',
  'hauptkategorien',
  'kategorien',
  'tags',
  'tag_kategorien',
  'packlisten_vorlagen',
  'vorlagen_eintraege',
  // Mitreisende, Haushalte, Einladungen, Mitgliedschaften (#403)
  'mitreisende',
  'mitreisenden_gruppe',
  'mitreisende_berechtigungen',
  'urlaub_mitreisende',
  'einladungen',
  'mandant_mitglieder',
  // Campingplätze, Aufenthalte, Rastplätze (#403)
  'campingplaetze',
  'campingplatz_fotos',
  'urlaub_campingplaetze',
  'urlaub_campingplatz_emails',
  'rastplaetze',
  // Startseiten-Hinweise und Einstellungen (#403)
  'attention_snooze',
  'app_einstellungen',
  // API-Nutzung (#403)
  'api_nutzung',
  // Buchungsimport (#403)
  'booking_import_pending',
  // Smart-Vorschläge und Packmuster (#403)
  'smart_vorschlaege',
  'packing_pattern_snapshot',
  // Integrationen (#403)
  'integration_tokens',
  'integration_calendar_token',
  'integration_ical_cache',
  'integration_vacation_state',
  'integration_webhooks',
  'integration_webhook_deliveries',
])

/** Umgestellte Tabellen, die der App-Code (noch) gar nicht abfragt – nur Datensicherung */
const OHNE_APP_SQL: Record<string, string> = {
  packlisten_vorlagen: 'Vorlagen haben keine Oberfläche mehr; Titel je Team eindeutig (Migration 0086)',
}

/** Dateien, die bewusst über alle Teams hinweg arbeiten – mit Begründung */
const AUSNAHMEN: Record<string, string> = {
  'src/lib/data-backup/': 'Datensicherung: je Team über den Bereich `{ mandantId }` (#407, `nurDatenDesTeams`); plattformweit nur der tägliche Cron',
  'src/lib/db/buchungsimport-empfang-alle-teams.ts':
    'E-Mail-Empfang ermittelt das Team aus dem Absender (eine Adresse für alle Teams); eigene Adresse je Team folgt, Plan §6.3',
}

const SQL_ZIEL = /\b(?:FROM|INTO|UPDATE|JOIN)\s+([a-z_][a-z0-9_]*)/gi
/** Template-Literale und einfache/doppelte Strings (mit Escapes) */
const STRING_LITERAL = /`(?:[^`\\]|\\.)*`|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/g

const root = process.cwd()

function quelldateien(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue
      out.push(...quelldateien(p))
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) {
      out.push(p)
    }
  }
  return out
}

interface Fund {
  datei: string
  zeile: number
  tabelle: string
  hatMandant: boolean
}

function sqlFunde(): Fund[] {
  const funde: Fund[] = []
  for (const pfad of quelldateien(join(root, 'src'))) {
    const datei = relative(root, pfad).split(sep).join('/')
    if (Object.keys(AUSNAHMEN).some((a) => datei.startsWith(a))) continue
    const text = readFileSync(pfad, 'utf8')
    for (const literal of text.matchAll(STRING_LITERAL)) {
      const inhalt = literal[0]
      const hatMandant = /\bmandant_id\b/.test(inhalt)
      for (const ziel of inhalt.matchAll(SQL_ZIEL)) {
        const tabelle = ziel[1]!.toLowerCase()
        if (!UMGESTELLTE_TABELLEN.has(tabelle)) continue
        const zeile = text.slice(0, (literal.index ?? 0) + (ziel.index ?? 0)).split('\n').length
        funde.push({ datei, zeile, tabelle, hatMandant })
      }
    }
  }
  return funde
}

describe('SQL-Wächter: Team-Filter auf umgestellten Tabellen (#403)', () => {
  const funde = sqlFunde()

  it('findet SQL auf den umgestellten Tabellen (Wächter läuft nicht ins Leere)', () => {
    for (const tabelle of UMGESTELLTE_TABELLEN) {
      if (tabelle in OHNE_APP_SQL) continue
      expect(funde.some((f) => f.tabelle === tabelle), `keine Abfrage auf ${tabelle} gefunden`).toBe(true)
    }
  })

  it('jede Anweisung auf einer umgestellten Tabelle nennt mandant_id', () => {
    const ohne = funde.filter((f) => !f.hatMandant).map((f) => `${f.datei}:${f.zeile} (${f.tabelle})`)
    expect(ohne).toEqual([])
  })
})

/**
 * Urlaube ohne Team-Filter (`getVacationsAlleTeams`, `getVacationAlleTeams`) nur dort, wo kein
 * Team bekannt ist: Crons und Worker. Neue Nutzer gehören hier mit Begründung hinein.
 */
const URLAUBE_ALLE_TEAMS_ERLAUBT: Record<string, string> = {
  'src/lib/db/vacations.ts': 'Definition',
  'src/lib/integration-events.ts': 'Durable Object: Rückfall für Debounce-Einträge ohne Team (vor #407)',
}

describe('Urlaube über alle Teams nur in freigegebenen Dateien (#403)', () => {
  it('kein anderer Code liest Urlaube ohne Team', () => {
    const nutzer = quelldateien(join(root, 'src'))
      .filter((p) => /\bgetVacations?AlleTeams\b/.test(readFileSync(p, 'utf8')))
      .map((p) => relative(root, p).split(sep).join('/'))
    expect(nutzer.filter((d) => !(d in URLAUBE_ALLE_TEAMS_ERLAUBT))).toEqual([])
  })
})
