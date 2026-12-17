/**
 * Daten für die Entfernen-Regel der Packliste (`canDeletePackingItem`, `canRemovePackAssignment`):
 * Teilnehmer des Urlaubs und Art/Zuordnungen der betroffenen Einträge – in drei Abfragen.
 */

import type { D1Database } from '@cloudflare/workers-types'
import type { Personentyp } from './types'
import type { EntfernbarerEintrag } from '@/lib/faehigkeiten'

export interface EntfernenKontext {
  /** Teilnehmer des Urlaubs mit Stammdaten */
  teilnehmer: Map<string, { id: string; personentyp: Personentyp; gruppe_id: string | null }>
  /** Einträge (normal und temporär) dieses Urlaubs */
  eintraege: Map<string, EntfernbarerEintrag>
}

const CHUNK = 80

export async function ladeEntfernenKontext(
  db: D1Database,
  mandantId: string,
  urlaubId: string,
  eintragIds: string[]
): Promise<EntfernenKontext> {
  const ids = [...new Set(eintragIds.filter(Boolean))]
  const teilnehmerRows = await db
    .prepare(
      `SELECT m.id AS id, COALESCE(m.personentyp, 'erwachsen') AS personentyp, m.gruppe_id AS gruppe_id
       FROM urlaub_mitreisende um
       JOIN mitreisende m ON m.id = um.mitreisender_id AND m.mandant_id = um.mandant_id
       WHERE um.urlaub_id = ? AND um.mandant_id = ?`
    )
    .bind(urlaubId, mandantId)
    .all<{ id: string; personentyp: Personentyp; gruppe_id: string | null }>()
  const teilnehmer = new Map((teilnehmerRows.results ?? []).map((t) => [t.id, t]))

  const eintraege = new Map<string, EntfernbarerEintrag>()
  for (let i = 0; i < ids.length; i += CHUNK) {
    const chunk = ids.slice(i, i + CHUNK)
    const ph = chunk.map(() => '?').join(',')
    const [arten, zuordnungen] = await db.batch([
      // Normale Einträge: Art aus der Ausrüstung; temporäre: pauschal, wenn ohne Personenzeilen
      db
        .prepare(
          `SELECT pe.id AS id, COALESCE(ag.mitreisenden_typ, 'pauschal') AS typ
           FROM packlisten_eintraege pe
           JOIN packlisten p ON p.id = pe.packliste_id AND p.mandant_id = pe.mandant_id
           LEFT JOIN ausruestungsgegenstaende ag ON ag.id = pe.gegenstand_id AND ag.mandant_id = pe.mandant_id
           WHERE pe.mandant_id = ? AND p.urlaub_id = ? AND pe.id IN (${ph})
           UNION ALL
           SELECT pet.id AS id, 'temporaer' AS typ
           FROM packlisten_eintraege_temporaer pet
           JOIN packlisten p ON p.id = pet.packliste_id AND p.mandant_id = pet.mandant_id
           WHERE pet.mandant_id = ? AND p.urlaub_id = ? AND pet.id IN (${ph})`
        )
        .bind(mandantId, urlaubId, ...chunk, mandantId, urlaubId, ...chunk),
      db
        .prepare(
          `SELECT packlisten_eintrag_id AS eintrag, mitreisender_id AS mitreisender
           FROM packlisten_eintrag_mitreisende WHERE mandant_id = ? AND packlisten_eintrag_id IN (${ph})
           UNION ALL
           SELECT packlisten_eintrag_id AS eintrag, mitreisender_id AS mitreisender
           FROM packlisten_eintrag_mitreisende_temporaer WHERE mandant_id = ? AND packlisten_eintrag_id IN (${ph})`
        )
        .bind(mandantId, ...chunk, mandantId, ...chunk),
    ])
    const personen = new Map<string, string[]>()
    for (const z of (zuordnungen?.results ?? []) as { eintrag: string; mitreisender: string }[]) {
      personen.set(z.eintrag, [...(personen.get(z.eintrag) ?? []), z.mitreisender])
    }
    for (const r of (arten?.results ?? []) as { id: string; typ: string }[]) {
      const zugeordnet = personen.get(r.id) ?? []
      eintraege.set(r.id, {
        pauschal: r.typ === 'pauschal' || (r.typ === 'temporaer' && zugeordnet.length === 0),
        // Personen ohne Teilnahme (Altlast) zählen als fremd – nicht bearbeitbar
        mitreisende: zugeordnet.map(
          (id) => teilnehmer.get(id) ?? { id, personentyp: 'erwachsen' as Personentyp, gruppe_id: null }
        ),
      })
    }
  }
  return { teilnehmer, eintraege }
}
