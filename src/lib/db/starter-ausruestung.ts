/**
 * Starter-Ausrüstung ins Team übernehmen (#256): Kopie aus dem Katalog mit Verweis `katalog_artikel_id`.
 * Ein Batch mit vier Anweisungen über `json_each` – unabhängig von der Zahl der Gegenstände (Free Tier).
 * Vorhandene Haupt-/Kategorien gleichen Namens werden mitgenutzt, schon übernommene oder gleichnamige
 * Gegenstände nicht doppelt angelegt.
 *
 * Neue Gegenstände sind „Immer dabei“ (abschaltbar): Der Packlisten-Generator sucht nur danach und nach Tags,
 * ohne das bliebe die erste Packliste leer. `transportId` ist der Packort – der Aufrufer prüft das Team.
 */
import type { D1Database } from '@cloudflare/workers-types'
import type { KatalogAuswahl } from '@/lib/katalog/starter-katalog'

export async function importiereStarterAusruestung(
  db: D1Database,
  mandantId: string,
  auswahl: KatalogAuswahl[],
  opts: { nurKategorien?: boolean; immerDabei?: boolean; transportId?: string | null } = {}
): Promise<number> {
  const hauptkategorien = [...new Map(auswahl.map((a) => [a.hauptkategorie.id, a.hauptkategorie])).values()].map(
    (hk) => ({ id: crypto.randomUUID(), titel: hk.titel, katalog: hk.id })
  )
  const kategorien = [
    ...new Map(auswahl.map((a) => [`${a.hauptkategorie.id}/${a.kategorie.id}`, a])).values(),
  ].map((a) => ({ id: crypto.randomUUID(), titel: a.kategorie.titel, hk: a.hauptkategorie.titel, katalog: a.kategorie.id }))
  const artikel = (opts.nurKategorien ? [] : auswahl).map((a) => ({
    id: crypto.randomUUID(),
    titel: a.artikel.titel,
    hk: a.hauptkategorie.titel,
    k: a.kategorie.titel,
    katalog: a.artikel.id,
    anzahl: a.artikel.anzahl ?? 1,
    typ: a.artikel.mitreisende ?? 'pauschal',
    regel: a.artikel.mengenregel ? JSON.stringify(a.artikel.mengenregel) : null,
  }))

  const ergebnis = await db.batch([
    db
      .prepare(
        `INSERT OR IGNORE INTO hauptkategorien (id, titel, reihenfolge, katalog_id, mandant_id)
         SELECT json_extract(j.value, '$.id'), json_extract(j.value, '$.titel'),
                (SELECT COALESCE(MAX(reihenfolge), 0) FROM hauptkategorien WHERE mandant_id = ?1) + j.key + 1,
                json_extract(j.value, '$.katalog'), ?1
         FROM json_each(?2) j`
      )
      .bind(mandantId, JSON.stringify(hauptkategorien)),
    db
      .prepare(
        `INSERT OR IGNORE INTO kategorien (id, titel, hauptkategorie_id, reihenfolge, katalog_id, mandant_id)
         SELECT json_extract(j.value, '$.id'), json_extract(j.value, '$.titel'), hk.id, j.key + 1,
                json_extract(j.value, '$.katalog'), hk.mandant_id
         FROM json_each(?2) j
         JOIN hauptkategorien hk ON hk.mandant_id = ?1 AND hk.titel = json_extract(j.value, '$.hk')`
      )
      .bind(mandantId, JSON.stringify(kategorien)),
    db
      .prepare(
        `INSERT INTO ausruestungsgegenstaende
           (id, was, kategorie_id, einzelgewicht, standard_anzahl, status, details, mitreisenden_typ, mengenregel,
            katalog_artikel_id, is_standard, transport_id, mandant_id)
         SELECT json_extract(j.value, '$.id'), json_extract(j.value, '$.titel'), k.id, 0,
                json_extract(j.value, '$.anzahl'), 'Normal', '', json_extract(j.value, '$.typ'),
                json_extract(j.value, '$.regel'), json_extract(j.value, '$.katalog'), ?3, ?4, k.mandant_id
         FROM json_each(?2) j
         JOIN hauptkategorien hk ON hk.mandant_id = ?1 AND hk.titel = json_extract(j.value, '$.hk')
         JOIN kategorien k ON k.mandant_id = ?1 AND k.hauptkategorie_id = hk.id AND k.titel = json_extract(j.value, '$.k')
         WHERE NOT EXISTS (
           SELECT 1 FROM ausruestungsgegenstaende x
           WHERE x.mandant_id = ?1
             AND (x.katalog_artikel_id = json_extract(j.value, '$.katalog')
                  OR (x.kategorie_id = k.id AND x.was = json_extract(j.value, '$.titel')))
         )`
      )
      .bind(mandantId, JSON.stringify(artikel), opts.immerDabei === false ? 0 : 1, opts.transportId ?? null),
    erledigtAnweisung(db, mandantId),
  ])
  return ergebnis[2]?.meta?.changes ?? 0
}

function erledigtAnweisung(db: D1Database, mandantId: string) {
  return db
    .prepare(`UPDATE mandanten SET onboarding_erledigt_am = datetime('now') WHERE id = ? AND onboarding_erledigt_am IS NULL`)
    .bind(mandantId)
}

/** Onboarding überspringen – wird danach nicht mehr angeboten */
export async function onboardingUeberspringen(db: D1Database, mandantId: string): Promise<void> {
  await erledigtAnweisung(db, mandantId).run()
}
