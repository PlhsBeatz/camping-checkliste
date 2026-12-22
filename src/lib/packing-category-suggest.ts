/**
 * Kategorie-Vorschlag: Regeln bei ähnlichem Namen, Auto-KI bei wirklich neuen Namen.
 */
import { createTranslator } from 'next-intl'
import { DEFAULT_LOCALE, type Locale } from '@/i18n/config'
import { mitAntwortsprache } from '@/lib/ai/antwortsprache'
import { nachrichten } from '@/lib/i18n/messages'
import type { D1Database } from '@cloudflare/workers-types'
import { chatJson } from '@/lib/ai/openrouter-client'
import { getAiCallCache, hashCacheKey, setAiCallCache } from '@/lib/ai/ai-call-cache'

import type { CategorySuggestMatch, GepacktFuerVorschlag } from '@/lib/category-suggest-types'
import {
  gepacktFuerAusCache,
  gepacktFuerAusKi,
  personenFuerPrompt,
  regelGepacktFuer,
  type VorschlagAusruestung,
  type VorschlagPerson,
} from '@/lib/gepackt-fuer-suggest'
import { logger } from '@/lib/logger'
import { normalizeName, tokenOverlap } from '@/lib/name-aehnlichkeit'

export type { CategorySuggestMatch }

type EquipmentNameRow = { id: string; was: string; kategorie_id: string }
/** Treffer mit Kategorie (ohne „Gepackt für“) */
type KategorieTreffer = Omit<CategorySuggestMatch, 'kategorie_id' | 'gepackt_fuer'> & { kategorie_id: string }

type TempNameRow = { was: string; kategorie_id: string; n: number }

export async function loadCategorySuggestCorpus(db: D1Database, mandantId: string): Promise<{
  equipment: EquipmentNameRow[]
  tempByName: TempNameRow[]
  categories: Array<{ id: string; titel: string; hauptkategorie_titel: string }>
}> {
  const [eqRes, tempRes, catRes] = await Promise.all([
    db
      .prepare(
        `SELECT id, was, kategorie_id FROM ausruestungsgegenstaende
         WHERE mandant_id = ? AND status != 'Ausgemustert'`
      )
      .bind(mandantId)
      .all<EquipmentNameRow>(),
    db
      .prepare(
        `SELECT was, kategorie_id, COUNT(*) as n
         FROM packlisten_eintraege_temporaer
         WHERE mandant_id = ?
         GROUP BY was, kategorie_id`
      )
      .bind(mandantId)
      .all<TempNameRow>(),
    db
      .prepare(
        `SELECT k.id, k.titel, hk.titel as hauptkategorie_titel
         FROM kategorien k
         JOIN hauptkategorien hk ON k.hauptkategorie_id = hk.id AND hk.mandant_id = k.mandant_id
         WHERE k.mandant_id = ?
         ORDER BY hk.reihenfolge, k.reihenfolge`
      )
      .bind(mandantId)
      .all<{ id: string; titel: string; hauptkategorie_titel: string }>(),
  ])
  return {
    equipment: eqRes.results || [],
    tempByName: tempRes.results || [],
    categories: catRes.results || [],
  }
}

function vorschlagT(locale: Locale) {
  return createTranslator({ locale, messages: nachrichten(locale), namespace: 'ausruestung.kategorieVorschlag' })
}

function ruleSuggest(
  name: string,
  corpus: Awaited<ReturnType<typeof loadCategorySuggestCorpus>>,
  locale: Locale = DEFAULT_LOCALE
): KategorieTreffer | null {
  const t = vorschlagT(locale)
  const needle = normalizeName(name)
  if (needle.length < 2) return null

  let bestEq: { row: EquipmentNameRow; score: number } | null = null
  for (const row of corpus.equipment) {
    const n = normalizeName(row.was)
    if (n === needle) {
      return {
        kategorie_id: row.kategorie_id,
        begruendung: t('wieVorhanden', { was: row.was }),
        quelle: 'regel',
        duplicate: { id: row.id, was: row.was, kategorie_id: row.kategorie_id },
      }
    }
    const score = tokenOverlap(row.was, name)
    if (score >= 0.55 && (!bestEq || score > bestEq.score)) {
      bestEq = { row, score }
    }
  }
  if (bestEq && bestEq.score >= 0.7) {
    return {
      kategorie_id: bestEq.row.kategorie_id,
      begruendung: t('aehnlich', { was: bestEq.row.was }),
      quelle: 'regel',
      duplicate: bestEq.score >= 0.85
        ? { id: bestEq.row.id, was: bestEq.row.was, kategorie_id: bestEq.row.kategorie_id }
        : null,
    }
  }

  let bestTemp: TempNameRow | null = null
  for (const row of corpus.tempByName) {
    if (normalizeName(row.was) === needle) {
      if (!bestTemp || row.n > bestTemp.n) bestTemp = row
    }
  }
  if (bestTemp) {
    return {
      kategorie_id: bestTemp.kategorie_id,
      begruendung: t('wiePackliste', { was: bestTemp.was }),
      quelle: 'regel',
      duplicate: null,
    }
  }

  return null
}

const CATEGORY_SYSTEM = `Du ordnest einen Camping-/Wohnwagen-Gegenstand einer vorhandenen Kategorie zu.
Antworte nur mit JSON: {"kategorie_id":"<id oder null>","begruendung":"<kurzer Satz>"}.
Wähle ausschließlich eine id aus der Liste. Keine neuen Kategorien erfinden. Wenn unsicher: kategorie_id null.`

/** Zusatz zum Prompt, wenn auch „Gepackt für“ gefragt ist (#473) */
const GEPACKT_FUER_SYSTEM = `Entscheide zusätzlich, für wen der Gegenstand gepackt wird, und ergänze im JSON:
"gepackt_fuer":"pauschal" | "alle" | "personen","personen":["P1"].
- "pauschal": wird gemeinsam genutzt, nur einmal für die ganze Gruppe (z. B. Zelt, Grill, Topf, Kinderwagen).
- "personen": jeder hat ein eigenes Exemplar, aber eindeutig nur bestimmte Personen brauchen es – etwa nur Kinder,
  nur Männer oder nur Frauen. Das Geschlecht nur aus der bisher zugeordneten Ausrüstung ableiten.
- "alle": jede Person braucht ein eigenes Exemplar (z. B. Zahnbürste, Schlafsack) oder du bist nicht sicher.`

/** Daten für den „Gepackt für“-Vorschlag, nur aus dem eigenen Team */
async function ladeGepacktFuerDaten(
  db: D1Database,
  mandantId: string
): Promise<{ personen: VorschlagPerson[]; ausruestung: VorschlagAusruestung[] }> {
  const [personenRes, ausruestungRes] = await Promise.all([
    db
      .prepare('SELECT id, name, personentyp FROM mitreisende WHERE mandant_id = ? ORDER BY id')
      .bind(mandantId)
      .all<VorschlagPerson>(),
    db
      .prepare(
        `SELECT a.was, a.mitreisenden_typ, GROUP_CONCAT(sm.mitreisender_id) AS personen
         FROM ausruestungsgegenstaende a
         LEFT JOIN ausruestungsgegenstaende_standard_mitreisende sm
           ON sm.gegenstand_id = a.id AND sm.mandant_id = a.mandant_id
         WHERE a.mandant_id = ? AND a.status NOT IN ('Ausgemustert', 'Fest Installiert')
         GROUP BY a.id ORDER BY a.id`
      )
      .bind(mandantId)
      .all<Pick<VorschlagAusruestung, 'was' | 'mitreisenden_typ'> & { personen: string | null }>(),
  ])
  return {
    personen: personenRes.results || [],
    ausruestung: (ausruestungRes.results || []).map((r) => ({
      was: r.was,
      mitreisenden_typ: r.mitreisenden_typ,
      standard_mitreisende: r.personen?.split(',') ?? [],
    })),
  }
}

type KiVorschlag = {
  kategorie: KategorieTreffer | null
  gepacktFuer: GepacktFuerVorschlag | null
}

async function aiSuggest(
  apiKey: string,
  mandantId: string,
  name: string,
  categories: Array<{ id: string; titel: string; hauptkategorie_titel: string }>,
  db: D1Database,
  locale: Locale = DEFAULT_LOCALE,
  gepackt: Awaited<ReturnType<typeof ladeGepacktFuerDaten>> | null = null
): Promise<KiVorschlag> {
  const t = vorschlagT(locale)
  const alsTreffer = (idRaw: unknown, begruendung: string): KategorieTreffer | null => {
    const id = idRaw == null || idRaw === '' ? null : String(idRaw)
    if (!id || !categories.some((c) => c.id === id)) return null
    return { kategorie_id: id, begruendung, quelle: 'ki', duplicate: null }
  }
  const catKey = categories.map((c) => c.id).join(',')
  // Sprache im Schlüssel: die Begründung ist Freitext in der Antwortsprache
  const cacheKey = hashCacheKey([
    ...(gepackt
      ? ['cat-gepackt', mandantId, gepackt.personen.map((p) => `${p.id}:${p.personentyp}`).join(',')]
      : ['cat']),
    locale,
    name.trim().toLowerCase(),
    catKey,
  ])
  const cached = await getAiCallCache(db, cacheKey)
  if (cached) {
    const kategorie = alsTreffer(cached.kategorie_id, String(cached.begruendung ?? t('frueher')))
    if (kategorie || gepackt) {
      return {
        kategorie,
        gepacktFuer: gepackt ? gepacktFuerAusCache(cached.gepackt_fuer, gepackt.personen) : null,
      }
    }
  }

  const list = categories
    .map((c) => `- ${c.id} | ${c.hauptkategorie_titel} / ${c.titel}`)
    .join('\n')
  const personen = gepackt
    ? `\n\nPersonen:\n${personenFuerPrompt(gepackt.personen, gepackt.ausruestung) || '–'}`
    : ''
  const result = await chatJson({
    modul: 'kategorievorschlag',
    mandantId,
    apiKey,
    system: mitAntwortsprache(gepackt ? `${CATEGORY_SYSTEM}\n${GEPACKT_FUER_SYSTEM}` : CATEGORY_SYSTEM, locale),
    user: `Gegenstand: ${name}\n\nKategorien:\n${list}${personen}`,
    temperature: 0.1,
    trigger: 'auto',
    title: 'Camping Packliste Kategorie',
  })

  const kategorie = alsTreffer(result.json.kategorie_id, String(result.json.begruendung ?? t('passend')))
  const gepacktFuer = gepackt ? gepacktFuerAusKi(result.json, gepackt.personen) : null
  if (kategorie || gepacktFuer) {
    await setAiCallCache(db, cacheKey, {
      kategorie_id: kategorie?.kategorie_id ?? null,
      begruendung: kategorie?.begruendung ?? null,
      ...(gepackt ? { gepackt_fuer: gepacktFuer } : {}),
    })
  }
  return { kategorie, gepacktFuer }
}

export async function suggestCategoryForName(
  db: D1Database,
  mandantId: string,
  name: string,
  opts: { apiKey?: string | null; allowAi: boolean; locale?: Locale; gepacktFuer?: boolean }
): Promise<CategorySuggestMatch | null> {
  const locale = opts.locale ?? DEFAULT_LOCALE
  const trimmed = name.trim()
  if (trimmed.length < 2) return null
  const [corpus, gepackt] = await Promise.all([
    loadCategorySuggestCorpus(db, mandantId),
    opts.gepacktFuer ? ladeGepacktFuerDaten(db, mandantId) : null,
  ])
  let kategorie = ruleSuggest(trimmed, corpus, locale)
  let gepacktFuer = gepackt ? regelGepacktFuer(trimmed, gepackt.ausruestung, gepackt.personen) : null

  const offen = !kategorie || (gepackt !== null && !gepacktFuer)
  if (offen && opts.allowAi && opts.apiKey) {
    try {
      const ki = await aiSuggest(opts.apiKey, mandantId, trimmed, corpus.categories, db, locale, gepackt)
      kategorie ??= ki.kategorie
      gepacktFuer ??= ki.gepacktFuer
    } catch (error) {
      // Vorschläge aus eigenen Daten nicht verlieren, wenn die KI ausfällt oder das Kontingent leer ist
      if (!kategorie && !gepacktFuer) throw error
      logger.warn('KI-Vorschlag fehlgeschlagen, nutze eigene Daten', error)
    }
  }

  if (!kategorie && !gepacktFuer) return null
  return {
    ...(kategorie ?? { kategorie_id: null, begruendung: '', quelle: 'regel', duplicate: null }),
    ...(gepackt ? { gepackt_fuer: gepacktFuer } : {}),
  }
}
