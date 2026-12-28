/**
 * Mehrfachbearbeitung der Ausrüstung: gemeinsame Regeln für Dialog, Offline-Anzeige und Server
 * (`src/lib/db/equipment-bulk.ts` bildet dieselben Regeln in SQL ab).
 */
import type { Category, EquipmentItem, Tag, TransportVehicle } from '@/lib/db/types'
import { getEquipmentStatusFieldLocks, isAusgemustertStatus, isFestInstalliertStatus } from '@/lib/equipment-form'
import type { EquipmentStatus } from '@/lib/equipment-import'

/** Höchstzahl je Anfrage – größere Auswahlen teilt der Client auf */
export const BULK_EQUIPMENT_MAX = 500

/** Nur gesetzte Felder werden geändert, alles andere bleibt je Gegenstand unverändert */
export interface BulkEquipmentPatch {
  kategorie_id?: string
  /** `null` = kein Transportmittel */
  transport_id?: string | null
  status?: EquipmentStatus
  is_standard?: boolean
  erst_abreisetag_gepackt?: boolean
  mitreisenden_typ?: EquipmentItem['mitreisenden_typ']
  /** Nur zusammen mit `mitreisenden_typ: 'ausgewaehlte'` */
  standard_mitreisende?: string[]
  tags_add?: string[]
  tags_remove?: string[]
}

export function inTeile<T>(liste: T[], groesse = BULK_EQUIPMENT_MAX): T[][] {
  const teile: T[][] = []
  for (let i = 0; i < liste.length; i += groesse) teile.push(liste.slice(i, i + groesse))
  return teile
}

function gemeinsam<T>(werte: T[]): T | undefined {
  const erster = werte[0]
  return werte.length > 0 && werte.every((w) => w === erster) ? erster : undefined
}

/** Vorbelegung des Dialogs: Werte, die alle ausgewählten Gegenstände gemeinsam haben */
export function bulkEquipmentVorgaben(items: EquipmentItem[]) {
  return {
    kategorie_id: gemeinsam(items.map((i) => i.kategorie_id)),
    transport_id: gemeinsam(items.map((i) => i.transport_id ?? null)),
    status: gemeinsam(items.map((i) => i.status)),
    is_standard: gemeinsam(items.map((i) => !!i.is_standard)),
    erst_abreisetag_gepackt: gemeinsam(items.map((i) => !!i.erst_abreisetag_gepackt)),
    mitreisenden_typ: gemeinsam(items.map((i) => i.mitreisenden_typ)),
  }
}

/** Fest installierte Gegenstände brauchen ein Transportmittel – so viele hätten danach keines */
export function festInstalliertOhneTransport(items: EquipmentItem[], patch: BulkEquipmentPatch): number {
  return items.filter((item) => {
    const transportId = patch.transport_id !== undefined ? patch.transport_id : item.transport_id
    return isFestInstalliertStatus(patch.status ?? item.status) && !transportId
  }).length
}

/**
 * Ausgemusterte und fest installierte Gegenstände, bei denen „Standard“, „Gepackt für“ und Tags
 * gesperrt sind (wie im Einzelformular) – diese Felder bleiben dort unverändert.
 */
export function anzahlMitGesperrtenFeldern(items: EquipmentItem[]): number {
  return items.filter((i) => getEquipmentStatusFieldLocks(i.status).tagsLocked).length
}

/** Änderung auf einen Gegenstand anwenden (Anzeige, solange die Anfrage noch in der Warteschlange liegt) */
export function applyBulkEquipmentPatch(
  item: EquipmentItem,
  patch: BulkEquipmentPatch,
  stammdaten: {
    categories: (Pick<Category, 'id' | 'titel'> & { hauptkategorie_titel?: string })[]
    transportVehicles: Pick<TransportVehicle, 'id' | 'name'>[]
    tags: Tag[]
    heute: string
  }
): EquipmentItem {
  const next: EquipmentItem = { ...item }
  if (patch.kategorie_id !== undefined) {
    const kategorie = stammdaten.categories.find((c) => c.id === patch.kategorie_id)
    next.kategorie_id = patch.kategorie_id
    next.kategorie_titel = kategorie?.titel
    next.hauptkategorie_titel = kategorie?.hauptkategorie_titel
  }
  if (patch.transport_id !== undefined) {
    next.transport_id = patch.transport_id
    next.transport_name = stammdaten.transportVehicles.find((t) => t.id === patch.transport_id)?.name
  }
  if (patch.status !== undefined) {
    next.status = patch.status
    next.ausgemustert_am = isAusgemustertStatus(patch.status)
      ? (isAusgemustertStatus(item.status) && item.ausgemustert_am) || stammdaten.heute
      : null
  }

  const sperren = getEquipmentStatusFieldLocks(next.status)
  if (patch.is_standard !== undefined && !sperren.standardLocked) next.is_standard = patch.is_standard
  if (patch.erst_abreisetag_gepackt !== undefined && !sperren.erstAbreisetagLocked) {
    next.erst_abreisetag_gepackt = patch.erst_abreisetag_gepackt
  }
  if (patch.mitreisenden_typ !== undefined && !sperren.gepacktFuerLocked) {
    next.mitreisenden_typ = patch.mitreisenden_typ
    if (patch.mitreisenden_typ === 'ausgewaehlte' && patch.standard_mitreisende) {
      next.standard_mitreisende = patch.standard_mitreisende
    }
  }
  if ((patch.tags_add || patch.tags_remove) && !sperren.tagsLocked) {
    const entfernen = new Set(patch.tags_remove)
    const bleibt = (item.tags ?? []).filter((t) => !entfernen.has(t.id))
    const vorhanden = new Set(bleibt.map((t) => t.id))
    const neu = stammdaten.tags.filter((t) => patch.tags_add?.includes(t.id) && !vorhanden.has(t.id))
    next.tags = [...bleibt, ...neu]
  }

  // Der Statuswechsel selbst setzt gesperrte Felder zurück (wie `normalizeEquipmentFormForStatus`)
  if (patch.status !== undefined && isFestInstalliertStatus(patch.status)) {
    next.is_standard = true
    next.erst_abreisetag_gepackt = false
    next.mitreisenden_typ = 'pauschal'
    next.standard_mitreisende = []
    next.tags = []
  } else if (patch.status !== undefined && isAusgemustertStatus(patch.status)) {
    next.is_standard = false
    next.tags = []
  }
  return next
}
