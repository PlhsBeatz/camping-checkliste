/**
 * Pack-Status und Gewichte
 */

import type { D1Database } from '@cloudflare/workers-types'
import { effectiveStuetzlast, isAnbau, isGezogen, isZugfaehig } from '../transport-types'
import { packEintragArt } from './packing-mitreisende'
import { getVacationTransports } from './transport'
import { TRANSPORT_NAME_SQL } from './transport-name'

export interface PackStatusTransportOverview {
  transportId: string
  transportName: string
  fahrzeugtyp?: string | null
  /** Kapazität: ZGG−Eigengewicht bzw. max_traglast bei Anbauten */
  zuladung: number
  festInstalliert: number
  beladung: number
  /** Körpergewichte der zugeordneten Personen */
  personenGewicht: number
  /** Anbauten: Eigengewicht+Beladung, die auf diesen Träger wirken */
  anbautenGewicht: number
  reserve: number
  /** Wirksames Stützlast-Limit (nur Zug/Gezogenes), sonst null */
  stuetzlastLimit?: number | null
  /** true wenn Anbau ohne gewählten Träger */
  anbauOhneTraeger?: boolean
  /** Hinweistext z.B. „+ X kg am Träger“ */
  traegerHinweis?: string | null
}

export interface PackStatusEntryOhneGewicht {
  id: string
  was: string
  anzahl: number
  /** Für Gewichtsberechnung: pauschal = anzahl, pro Person = Summe der zugeordneten Mengen */
  effective_anzahl: number
  mitreisenden_typ?: 'pauschal' | 'alle' | 'ausgewaehlte'
  /** Anzahl zugeordneter Personen (nur bei personengebundenen Einträgen) */
  personen_anzahl?: number
  hauptkategorie: string
  transport_id?: string | null
  transport_name?: string | null
  gegenstand_id?: string
  is_temporaer?: boolean
}

export interface PackStatusProgressHauptkategorie {
  hauptkategorie: string
  gepackt: number
  gesamt: number
  prozent: number
}

export interface PackStatusData {
  transportOverview: PackStatusTransportOverview[]
  entriesOhneGewicht: PackStatusEntryOhneGewicht[]
  progressHauptkategorien: PackStatusProgressHauptkategorie[]
}

/**
 * Pack-Status für einen Urlaub: Gewichtsübersicht, Einträge ohne Gewicht, Fortschritt
 */
export async function getPackStatus(
  db: D1Database,
  mandantId: string,
  vacationId: string
): Promise<PackStatusData | null> {
  try {
    const packlisteResult = await db
      .prepare('SELECT id FROM packlisten WHERE urlaub_id = ? AND mandant_id = ?')
      .bind(vacationId, mandantId)
      .first<{ id: string }>()
    const packlisteId = packlisteResult?.id
    if (!packlisteId) return null

    const transporte = await getVacationTransports(db, mandantId, vacationId)
    const transportIds = transporte.map((t) => t.id)
    const transportIdSet = new Set(transportIds)

    // Festgewicht nur für Urlaubs-Transporte (2 Batch-Queries)
    const festSums = new Map<string, { manuell: number; equipment: number }>()
    for (const t of transporte) {
      festSums.set(t.id, { manuell: 0, equipment: 0 })
    }
    if (transportIds.length > 0) {
      const placeholders = transportIds.map(() => '?').join(',')
      const manuellAll = await db
        .prepare(
          `SELECT transport_id, COALESCE(SUM(gewicht), 0) as s
           FROM transportmittel_festgewicht_manuell
           WHERE mandant_id = ? AND transport_id IN (${placeholders})
           GROUP BY transport_id`
       )
       .bind(mandantId, ...transportIds)
        .all<{ transport_id: string; s: number }>()
      for (const r of manuellAll.results || []) {
        const entry = festSums.get(r.transport_id)
        if (entry) entry.manuell = r.s
      }
      const equipAll = await db
        .prepare(
          `SELECT transport_id, COALESCE(SUM(einzelgewicht * COALESCE(standard_anzahl, 1)), 0) as s
           FROM ausruestungsgegenstaende
           WHERE mandant_id = ? AND status = 'Fest Installiert' AND transport_id IN (${placeholders})
           GROUP BY transport_id`
        )
        .bind(mandantId, ...transportIds)
        .all<{ transport_id: string; s: number }>()
      for (const r of equipAll.results || []) {
        const entry = festSums.get(r.transport_id)
        if (entry) entry.equipment = r.s
      }
    }

    const beladungQuery = `
      SELECT pe.transport_id,
        COALESCE(SUM(
          CASE
            WHEN ag.mitreisenden_typ = 'pauschal' THEN COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) * pe.anzahl
            ELSE COALESCE(pem.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) * COALESCE(pem.anzahl, pe.anzahl)
          END
        ), 0) as gewicht
      FROM packlisten_eintraege pe
      JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
      LEFT JOIN packlisten_eintrag_mitreisende pem ON pem.packlisten_eintrag_id = pe.id AND pem.mandant_id = pe.mandant_id
      WHERE pe.packliste_id = ? AND pe.mandant_id = ? AND pe.transport_id IS NOT NULL
        AND (ag.mitreisenden_typ = 'pauschal' OR pem.mitreisender_id IS NOT NULL)
        AND (
          (ag.mitreisenden_typ = 'pauschal' AND COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) IS NOT NULL AND COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) > 0)
          OR (ag.mitreisenden_typ != 'pauschal' AND COALESCE(pem.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) IS NOT NULL AND COALESCE(pem.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) > 0)
        )
      GROUP BY pe.transport_id
    `
    const beladungResult = await db
      .prepare(beladungQuery)
      .bind(packlisteId, mandantId)
      .all<{ transport_id: string; gewicht: number }>()
    const beladungByTransport = new Map<string, number>()
    for (const t of transporte) {
      beladungByTransport.set(t.id, 0)
    }
    for (const r of beladungResult.results || []) {
      if (!transportIdSet.has(r.transport_id)) continue
      const cur = beladungByTransport.get(r.transport_id) ?? 0
      beladungByTransport.set(r.transport_id, cur + r.gewicht)
    }

    const tempBeladungQuery = `
      SELECT pet.transport_id,
        COALESCE(SUM(
          CASE
            WHEN pem.mitreisender_id IS NULL THEN pet.einzelgewicht * pet.anzahl
            ELSE COALESCE(pem.einzelgewicht_override, pet.einzelgewicht) * COALESCE(pem.anzahl, pet.anzahl)
          END
        ), 0) as gewicht
      FROM packlisten_eintraege_temporaer pet
      LEFT JOIN packlisten_eintrag_mitreisende_temporaer pem ON pem.packlisten_eintrag_id = pet.id AND pem.mandant_id = pet.mandant_id
      WHERE pet.packliste_id = ? AND pet.mandant_id = ? AND pet.transport_id IS NOT NULL
        AND (
          (pem.mitreisender_id IS NULL AND pet.einzelgewicht IS NOT NULL AND pet.einzelgewicht > 0)
          OR (pem.mitreisender_id IS NOT NULL AND COALESCE(pem.einzelgewicht_override, pet.einzelgewicht) IS NOT NULL AND COALESCE(pem.einzelgewicht_override, pet.einzelgewicht) > 0)
        )
        AND (
          pem.mitreisender_id IS NOT NULL
          OR NOT EXISTS (
            SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
          )
        )
      GROUP BY pet.transport_id
    `
    const tempBeladungResult = await db
      .prepare(tempBeladungQuery)
      .bind(packlisteId, mandantId)
      .all<{ transport_id: string; gewicht: number }>()
    for (const r of tempBeladungResult.results || []) {
      if (!transportIdSet.has(r.transport_id)) continue
      const cur = beladungByTransport.get(r.transport_id) ?? 0
      beladungByTransport.set(r.transport_id, cur + r.gewicht)
    }

    // Pauschalen: pro Kategorie/Hauptkategorie genau einmal, wenn mindestens ein inbegriffener Eintrag
    const mitreisendeCountResult = await db
      .prepare('SELECT COUNT(*) as c FROM urlaub_mitreisende WHERE urlaub_id = ? AND mandant_id = ?')
      .bind(vacationId, mandantId)
      .first<{ c: number }>()
    const mitreisendeCount = mitreisendeCountResult?.c ?? 0
    const firstZug = transporte.find((t) => isZugfaehig(t.fahrzeugtyp))
    const firstTransportId = firstZug?.id ?? transporte[0]?.id ?? null

    // Kategorien mit Pauschale: Hat mindestens ein inbegriffenes Item in der Packliste?
    const kategorienPauschalResult = await db
      .prepare(
        `SELECT k.id, k.pauschalgewicht, k.pauschal_pro_person, k.pauschal_transport_id
         FROM kategorien k
         WHERE (k.pauschalgewicht IS NOT NULL AND k.pauschalgewicht > 0)
           AND EXISTS (
             SELECT 1 FROM packlisten_eintraege pe
             JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
             WHERE pe.packliste_id = ? AND pe.mandant_id = ? AND ag.kategorie_id = k.id
               AND COALESCE(ag.in_pauschale_inbegriffen, 0) = 1
           )`
      )
      .bind(packlisteId, mandantId)
      .all<{ id: string; pauschalgewicht: number; pauschal_pro_person?: number; pauschal_transport_id?: string | null }>()

    for (const row of kategorienPauschalResult.results || []) {
      const gewicht =
        Number(row.pauschalgewicht) * (row.pauschal_pro_person ? mitreisendeCount : 1)
      const tid = row.pauschal_transport_id || firstTransportId
      if (tid && transportIdSet.has(tid)) {
        const cur = beladungByTransport.get(tid) ?? 0
        beladungByTransport.set(tid, cur + gewicht)
      }
    }

    // Hauptkategorien mit Pauschale: Inbegriffene Items in Unterkategorien OHNE eigene Pauschale
    const hauptkategorienPauschalResult = await db
      .prepare(
        `SELECT hk.id, hk.pauschalgewicht, hk.pauschal_pro_person, hk.pauschal_transport_id
         FROM hauptkategorien hk
         WHERE (hk.pauschalgewicht IS NOT NULL AND hk.pauschalgewicht > 0)
           AND EXISTS (
             SELECT 1 FROM packlisten_eintraege pe
             JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
             JOIN kategorien k ON ag.kategorie_id = k.id
             WHERE pe.packliste_id = ? AND pe.mandant_id = ? AND k.hauptkategorie_id = hk.id
               AND COALESCE(ag.in_pauschale_inbegriffen, 0) = 1
               AND (k.pauschalgewicht IS NULL OR k.pauschalgewicht = 0)
           )`
      )
      .bind(packlisteId, mandantId)
      .all<{ id: string; pauschalgewicht: number; pauschal_pro_person?: number; pauschal_transport_id?: string | null }>()

    for (const row of hauptkategorienPauschalResult.results || []) {
      const gewicht =
        Number(row.pauschalgewicht) * (row.pauschal_pro_person ? mitreisendeCount : 1)
      const tid = row.pauschal_transport_id || firstTransportId
      if (tid && transportIdSet.has(tid)) {
        const cur = beladungByTransport.get(tid) ?? 0
        beladungByTransport.set(tid, cur + gewicht)
      }
    }

    // Personengewichte (eine Batch-Query)
    const personenGewichtByTransport = new Map<string, number>()
    for (const t of transporte) personenGewichtByTransport.set(t.id, 0)
    const zugIds = transporte.filter((t) => isZugfaehig(t.fahrzeugtyp)).map((t) => t.id)
    // Ohne Sitzplatz-Zuordnung („Automatisch“): erstes Zugfahrzeug im Urlaub
    const defaultSitzId = zugIds[0] ?? null
    const personenRows = await db
      .prepare(
        `SELECT um.transport_id as sitz_transport_id, m.koerpergewicht
         FROM urlaub_mitreisende um
         INNER JOIN mitreisende m ON m.id = um.mitreisender_id AND m.mandant_id = um.mandant_id
         WHERE um.urlaub_id = ? AND um.mandant_id = ?`
      )
      .bind(vacationId, mandantId)
      .all<{ sitz_transport_id: string | null; koerpergewicht: number | null }>()
    for (const r of personenRows.results || []) {
      const kg = r.koerpergewicht != null ? Number(r.koerpergewicht) : 0
      if (!(kg > 0)) continue
      // Sitzplatz nur zählen, wenn es ein Zugfahrzeug des Urlaubs ist
      const sitzOk =
        r.sitz_transport_id &&
        transportIdSet.has(r.sitz_transport_id) &&
        zugIds.includes(r.sitz_transport_id)
      const tid = sitzOk ? r.sitz_transport_id! : defaultSitzId
      if (!tid) continue
      personenGewichtByTransport.set(tid, (personenGewichtByTransport.get(tid) ?? 0) + kg)
    }

    // Anbau-Aufschlag auf Träger (Memory)
    const anbautenGewichtByTraeger = new Map<string, number>()
    for (const t of transporte) anbautenGewichtByTraeger.set(t.id, 0)
    for (const anbau of transporte.filter((t) => isAnbau(t.fahrzeugtyp))) {
      const beladungAnbau = beladungByTransport.get(anbau.id) ?? 0
      const aufschlag = anbau.eigengewicht + beladungAnbau
      const traegerId = anbau.traeger_transport_id
      if (traegerId && transportIdSet.has(traegerId)) {
        anbautenGewichtByTraeger.set(
          traegerId,
          (anbautenGewichtByTraeger.get(traegerId) ?? 0) + aufschlag
        )
      }
    }

    const zugVehicles = transporte.filter((t) => isZugfaehig(t.fahrzeugtyp))
    const gezogenVehicles = transporte.filter((t) => isGezogen(t.fahrzeugtyp))
    const firstZugVehicle = zugVehicles[0]
    const firstGezogenVehicle = gezogenVehicles[0]
    const stuetzlastLimit =
      firstZugVehicle && firstGezogenVehicle
        ? effectiveStuetzlast(firstZugVehicle.max_stuetzlast, firstGezogenVehicle.max_stuetzlast)
        : null

    const transportOverview: PackStatusTransportOverview[] = transporte.map((t) => {
      const isAnbauTyp = isAnbau(t.fahrzeugtyp)
      const zuladung = isAnbauTyp
        ? t.max_traglast != null && t.max_traglast > 0
          ? t.max_traglast
          : Math.max(t.zul_gesamtgewicht - t.eigengewicht, 0)
        : t.zul_gesamtgewicht - t.eigengewicht
      const fest = festSums.get(t.id)
      const festInstalliert = fest ? fest.manuell + fest.equipment : 0
      const beladung = beladungByTransport.get(t.id) ?? 0
      const personenGewicht = personenGewichtByTransport.get(t.id) ?? 0
      const anbautenGewicht = anbautenGewichtByTraeger.get(t.id) ?? 0
      // Anbau: Reserve gegen Traglast (ohne Eigengewicht/Personen/Fest)
      // Träger: Zuladung − Fest − Beladung − Personen − Anbauten
      const reserve = isAnbauTyp
        ? zuladung - beladung
        : zuladung - festInstalliert - beladung - personenGewicht - anbautenGewicht
      const anbauOhneTraeger =
        isAnbauTyp &&
        (!t.traeger_transport_id || !transportIdSet.has(t.traeger_transport_id))
      let traegerHinweis: string | null = null
      if (isAnbauTyp && t.traeger_transport_id && transportIdSet.has(t.traeger_transport_id)) {
        const aufschlag = t.eigengewicht + beladung
        const traeger = transporte.find((x) => x.id === t.traeger_transport_id)
        traegerHinweis = `+ ${aufschlag.toFixed(1).replace(/\.0$/, '')} kg am ${traeger?.name ?? 'Träger'}`
      }
      return {
        transportId: t.id,
        transportName: t.name,
        fahrzeugtyp: t.fahrzeugtyp ?? null,
        zuladung,
        festInstalliert: isAnbauTyp ? 0 : festInstalliert,
        beladung,
        personenGewicht: isAnbauTyp ? 0 : personenGewicht,
        anbautenGewicht: isAnbauTyp ? 0 : anbautenGewicht,
        reserve,
        stuetzlastLimit:
          isZugfaehig(t.fahrzeugtyp) || isGezogen(t.fahrzeugtyp) ? stuetzlastLimit : null,
        anbauOhneTraeger,
        traegerHinweis,
      }
    })

    const ohneGewichtQuery = `
      SELECT * FROM (
        SELECT pe.id, pe.gegenstand_id, ag.was, pe.anzahl, hk.titel as hauptkategorie,
          pe.transport_id, ${TRANSPORT_NAME_SQL} as transport_name, 0 as is_temporaer,
          COALESCE(ag.mitreisenden_typ, 'pauschal') as mitreisenden_typ,
          CASE
            WHEN COALESCE(ag.mitreisenden_typ, 'pauschal') = 'pauschal' THEN pe.anzahl
            ELSE COALESCE((
              SELECT SUM(COALESCE(pem2.anzahl, pe.anzahl))
              FROM packlisten_eintrag_mitreisende pem2
              WHERE pem2.packlisten_eintrag_id = pe.id
            ), 0)
          END as effective_anzahl,
          CASE
            WHEN COALESCE(ag.mitreisenden_typ, 'pauschal') = 'pauschal' THEN 0
            ELSE COALESCE((
              SELECT COUNT(*)
              FROM packlisten_eintrag_mitreisende pem2
              WHERE pem2.packlisten_eintrag_id = pe.id
            ), 0)
          END as personen_anzahl
        FROM packlisten_eintraege pe
        JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
        JOIN kategorien k ON ag.kategorie_id = k.id
        JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
        LEFT JOIN transportmittel t ON pe.transport_id = t.id AND t.mandant_id = pe.mandant_id
        WHERE pe.packliste_id = ? AND pe.mandant_id = ? AND ag.status != 'Fest Installiert'
          AND COALESCE(ag.in_pauschale_inbegriffen, 0) = 0
          AND (
            (COALESCE(ag.mitreisenden_typ, 'pauschal') = 'pauschal'
              AND (COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) IS NULL OR COALESCE(pe.einzelgewicht_override, ag.einzelgewicht) = 0))
            OR (COALESCE(ag.mitreisenden_typ, 'pauschal') != 'pauschal'
              AND EXISTS (
                SELECT 1 FROM packlisten_eintrag_mitreisende pem_m
                WHERE pem_m.packlisten_eintrag_id = pe.id
                  AND COALESCE(pem_m.anzahl, pe.anzahl) > 0
                  AND (COALESCE(pem_m.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) IS NULL
                       OR COALESCE(pem_m.einzelgewicht_override, pe.einzelgewicht_override, ag.einzelgewicht) = 0)
              ))
          )
        UNION ALL
        SELECT pet.id, NULL as gegenstand_id, pet.was, pet.anzahl, hk.titel as hauptkategorie,
          pet.transport_id, ${TRANSPORT_NAME_SQL} as transport_name, 1 as is_temporaer,
          CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) THEN 'pauschal'
            ELSE 'ausgewaehlte'
          END as mitreisenden_typ,
          CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) THEN pet.anzahl
            ELSE COALESCE((
              SELECT SUM(COALESCE(pem2.anzahl, pet.anzahl))
              FROM packlisten_eintrag_mitreisende_temporaer pem2
              WHERE pem2.packlisten_eintrag_id = pet.id
            ), 0)
          END as effective_anzahl,
          CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) THEN 0
            ELSE COALESCE((
              SELECT COUNT(*)
              FROM packlisten_eintrag_mitreisende_temporaer pem2
              WHERE pem2.packlisten_eintrag_id = pet.id
            ), 0)
          END as personen_anzahl
        FROM packlisten_eintraege_temporaer pet
        JOIN kategorien k ON pet.kategorie_id = k.id
        JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
        LEFT JOIN transportmittel t ON pet.transport_id = t.id AND t.mandant_id = pet.mandant_id
        WHERE pet.packliste_id = ? AND pet.mandant_id = ?
          AND (
            (NOT EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) AND (pet.einzelgewicht IS NULL OR pet.einzelgewicht = 0))
            OR (EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer x WHERE x.packlisten_eintrag_id = pet.id
            ) AND EXISTS (
              SELECT 1 FROM packlisten_eintrag_mitreisende_temporaer pem_m
              WHERE pem_m.packlisten_eintrag_id = pet.id
                AND COALESCE(pem_m.anzahl, pet.anzahl) > 0
                AND (COALESCE(pem_m.einzelgewicht_override, pet.einzelgewicht) IS NULL
                     OR COALESCE(pem_m.einzelgewicht_override, pet.einzelgewicht) = 0)
            ))
          )
      )
      ORDER BY COALESCE(transport_name, 'zzz'), hauptkategorie, was
    `
    const ohneGewichtResult = await db
      .prepare(ohneGewichtQuery)
      .bind(packlisteId, mandantId, packlisteId, mandantId)
      .all<{
        id: string
        gegenstand_id: string | null
        was: string
        anzahl: number
        effective_anzahl: number
        mitreisenden_typ: string
        personen_anzahl: number
        hauptkategorie: string
        transport_id: string | null
        transport_name: string | null
        is_temporaer: number
      }>()
    const entriesOhneGewicht: PackStatusEntryOhneGewicht[] = (ohneGewichtResult.results || []).map(
      (r) => ({
        id: r.id,
        was: r.was,
        anzahl: r.anzahl,
        effective_anzahl: Number(r.effective_anzahl) || 0,
        mitreisenden_typ: (r.mitreisenden_typ || 'pauschal') as 'pauschal' | 'alle' | 'ausgewaehlte',
        personen_anzahl: Number(r.personen_anzahl) || 0,
        hauptkategorie: r.hauptkategorie,
        transport_id: r.transport_id ?? null,
        transport_name: r.transport_name ?? null,
        gegenstand_id: r.gegenstand_id ?? undefined,
        is_temporaer: !!r.is_temporaer,
      })
    )

    const progressQuery = `
      SELECT hk.titel as hauptkategorie,
        SUM(CASE WHEN ag.mitreisenden_typ = 'pauschal' THEN 1 ELSE 0 END) +
        SUM(CASE WHEN ag.mitreisenden_typ != 'pauschal' AND pem.mitreisender_id IS NOT NULL THEN 1 ELSE 0 END) as gesamt,
        SUM(CASE WHEN ag.mitreisenden_typ = 'pauschal' AND pe.gepackt THEN 1 ELSE 0 END) +
        SUM(CASE WHEN ag.mitreisenden_typ != 'pauschal' AND pem.gepackt THEN 1 ELSE 0 END) as gepackt
      FROM packlisten_eintraege pe
      JOIN ausruestungsgegenstaende ag ON pe.gegenstand_id = ag.id
      JOIN kategorien k ON ag.kategorie_id = k.id
      JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id
      LEFT JOIN packlisten_eintrag_mitreisende pem ON pem.packlisten_eintrag_id = pe.id AND pem.mandant_id = pe.mandant_id
      WHERE pe.packliste_id = ? AND pe.mandant_id = ? AND ag.status != 'Fest Installiert'
      GROUP BY hk.id, hk.titel, hk.reihenfolge
      ORDER BY hk.reihenfolge
    `
    const progressResult = await db
      .prepare(progressQuery)
      .bind(packlisteId, mandantId)
      .all<{ hauptkategorie: string; gesamt: number; gepackt: number }>()

    const progressHauptkategorien: PackStatusProgressHauptkategorie[] = (
      progressResult.results || []
    ).map((r) => {
      const gesamt = Number(r.gesamt) || 0
      const gepackt = Number(r.gepackt) || 0
      return {
        hauptkategorie: r.hauptkategorie,
        gepackt,
        gesamt,
        prozent: gesamt > 0 ? Math.round((gepackt / gesamt) * 100) : 0
      }
    })

    return {
      transportOverview,
      entriesOhneGewicht,
      progressHauptkategorien
    }
  } catch (error) {
    console.error('Error fetching pack status:', error)
    return null
  }
}

export type PackEntryWeightScope = 'equipment' | 'packlist'

/**
 * Gewicht für einen Packlisteneintrag setzen (Ausrüstung oder urlaubsspezifischer Override).
 */
export async function setPackEntryWeight(
  db: D1Database,
  mandantId: string,
  packEntryId: string,
  weight: number,
  scope: PackEntryWeightScope
): Promise<boolean> {
  if (weight <= 0 || !Number.isFinite(weight)) return false

  try {
    const art = await packEintragArt(db, mandantId, packEntryId)
    if (!art) return false
    if (art === 'temporaer') {
      const r = await db
        .prepare(
          `UPDATE packlisten_eintraege_temporaer SET einzelgewicht = ?, updated_at = datetime('now')
           WHERE id = ? AND mandant_id = ?`
        )
        .bind(weight, packEntryId, mandantId)
        .run()
      return r.meta.changes > 0
    }

    const entry = await db
      .prepare('SELECT gegenstand_id FROM packlisten_eintraege WHERE id = ? AND mandant_id = ?')
      .bind(packEntryId, mandantId)
      .first<{ gegenstand_id: string }>()
    if (!entry?.gegenstand_id) return false

    if (scope === 'equipment') {
      // Ausrüstung desselben Teams (Spalte seit 0083; Modul Ausrüstung folgt, #403)
      await db.batch([
        db
          .prepare('UPDATE ausruestungsgegenstaende SET einzelgewicht = ? WHERE id = ? AND mandant_id = ?')
          .bind(weight, entry.gegenstand_id, mandantId),
        db
          .prepare(
            `UPDATE packlisten_eintraege SET einzelgewicht_override = NULL, updated_at = datetime('now')
             WHERE id = ? AND mandant_id = ?`
          )
          .bind(packEntryId, mandantId),
      ])
      return true
    }

    const r = await db
      .prepare(
        `UPDATE packlisten_eintraege SET einzelgewicht_override = ?, updated_at = datetime('now')
         WHERE id = ? AND mandant_id = ?`
      )
      .bind(weight, packEntryId, mandantId)
      .run()
    return r.meta.changes > 0
  } catch (error) {
    console.error('Error setting pack entry weight:', error)
    return false
  }
}

/**
 * Urlaubsspezifisches Gewicht zurücksetzen (Override löschen → Ausrüstungswert gilt wieder).
 */
export async function clearPackEntryWeightOverride(
  db: D1Database,
  mandantId: string,
  packEntryId: string,
  mitreisenderId?: string
): Promise<boolean> {
  try {
    if (mitreisenderId) {
      return clearPackEntryPersonWeightOverride(db, mandantId, packEntryId, mitreisenderId)
    }

    const art = await packEintragArt(db, mandantId, packEntryId)
    if (!art) return false
    if (art === 'temporaer') {
      const r = await db
        .prepare(
          `UPDATE packlisten_eintraege_temporaer SET einzelgewicht = NULL, updated_at = datetime('now')
           WHERE id = ? AND mandant_id = ?`
        )
        .bind(packEntryId, mandantId)
        .run()
      return r.meta.changes > 0
    }

    const r = await db
      .prepare(
        `UPDATE packlisten_eintraege SET einzelgewicht_override = NULL, updated_at = datetime('now')
         WHERE id = ? AND mandant_id = ?`
      )
      .bind(packEntryId, mandantId)
      .run()
    return r.meta.changes > 0
  } catch (error) {
    console.error('Error clearing pack entry weight override:', error)
    return false
  }
}

/**
 * Urlaubsspezifisches Gewicht nur für eine Person setzen.
 */
export async function setPackEntryPersonWeight(
  db: D1Database,
  mandantId: string,
  packEntryId: string,
  mitreisenderId: string,
  weight: number
): Promise<boolean> {
  if (weight <= 0 || !Number.isFinite(weight)) return false

  try {
    const art = await packEintragArt(db, mandantId, packEntryId)
    if (!art) return false
    const table = art === 'temporaer'
      ? 'packlisten_eintrag_mitreisende_temporaer'
      : 'packlisten_eintrag_mitreisende'
    const r = await db
      .prepare(
        `UPDATE ${table} SET einzelgewicht_override = ?
         WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
      )
      .bind(weight, packEntryId, mitreisenderId, mandantId)
      .run()
    return r.meta.changes > 0
  } catch (error) {
    console.error('Error setting pack entry person weight:', error)
    return false
  }
}

/**
 * Personenspezifisches Gewicht zurücksetzen (Override löschen).
 */
export async function clearPackEntryPersonWeightOverride(
  db: D1Database,
  mandantId: string,
  packEntryId: string,
  mitreisenderId: string
): Promise<boolean> {
  try {
    const art = await packEintragArt(db, mandantId, packEntryId)
    if (!art) return false
    const table = art === 'temporaer'
      ? 'packlisten_eintrag_mitreisende_temporaer'
      : 'packlisten_eintrag_mitreisende'
    const r = await db
      .prepare(
        `UPDATE ${table} SET einzelgewicht_override = NULL
         WHERE packlisten_eintrag_id = ? AND mitreisender_id = ? AND mandant_id = ?`
      )
      .bind(packEntryId, mitreisenderId, mandantId)
      .run()
    return r.meta.changes > 0
  } catch (error) {
    console.error('Error clearing pack entry person weight override:', error)
    return false
  }
}
