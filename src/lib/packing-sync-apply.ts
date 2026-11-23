import type { PackingItem } from '@/lib/db/types'
import type { PackingSyncPatchOp } from '@/lib/packing-sync'

/**
 * Wendet Gepackt-Delta-Patches auf eine lokale Packliste an (kein Server-Fetch).
 *
 * Protokoll (siehe `PackingSyncPatchOp`):
 * - `gepackt: true` → echt gepackt (ggf. inkl. Vormerkungs-Reset, z. B. Bestätigung).
 * - `gepackt: false` ohne `gepackt_vorgemerkt` → entpackt, Vormerkung wird mit gelöscht.
 * - `gepackt: false` mit `gepackt_vorgemerkt` → reine Vormerkungs-Änderung, `gepackt` bleibt.
 */
export function applyPackingSyncPatches(
  items: PackingItem[],
  patches: PackingSyncPatchOp[]
): PackingItem[] {
  if (patches.length === 0) return items

  let next = items
  for (const patch of patches) {
    next = applyOnePatch(next, patch)
  }
  return next
}

/**
 * Nur Vormerkung ändern: Vormerken (`gepackt_vorgemerkt: true`) oder Vormerkung
 * entfernen (`gepackt: false` + `gepackt_vorgemerkt: false`). `gepackt: true` mit
 * `gepackt_vorgemerkt: false` ist dagegen eine Bestätigung (echt gepackt).
 */
function isVormerkungOnly(patch: { gepackt: boolean; gepackt_vorgemerkt?: boolean }): boolean {
  if (patch.gepackt_vorgemerkt === undefined) return false
  return patch.gepackt_vorgemerkt || !patch.gepackt
}

function applyOnePatch(items: PackingItem[], patch: PackingSyncPatchOp): PackingItem[] {
  switch (patch.op) {
    case 'item-gepackt':
      return items.map((item) => {
        if (item.id !== patch.id) return item
        if (isVormerkungOnly(patch)) {
          return {
            ...item,
            gepackt_vorgemerkt: patch.gepackt_vorgemerkt,
            gepackt_vorgemerkt_durch:
              patch.gepackt_vorgemerkt_durch !== undefined
                ? patch.gepackt_vorgemerkt_durch ?? undefined
                : item.gepackt_vorgemerkt_durch,
          }
        }
        if (patch.gepackt) {
          return {
            ...item,
            gepackt: true,
            ...(patch.gepackt_vorgemerkt !== undefined && {
              gepackt_vorgemerkt: patch.gepackt_vorgemerkt,
            }),
            ...(patch.gepackt_vorgemerkt_durch !== undefined && {
              gepackt_vorgemerkt_durch: patch.gepackt_vorgemerkt_durch ?? undefined,
            }),
          }
        }
        return { ...item, gepackt: false, gepackt_vorgemerkt: false, gepackt_vorgemerkt_durch: undefined }
      })

    case 'mitreisender-gepackt':
      return items.map((item) => {
        if (item.id !== patch.id) return item
        const mitreisende = [...(item.mitreisende ?? [])]
        const idx = mitreisende.findIndex((m) => m.mitreisender_id === patch.mitreisenderId)

        if (idx >= 0) {
          const cur = mitreisende[idx]!
          if (isVormerkungOnly(patch)) {
            mitreisende[idx] = { ...cur, gepackt_vorgemerkt: patch.gepackt_vorgemerkt }
          } else if (patch.gepackt) {
            mitreisende[idx] = {
              ...cur,
              gepackt: true,
              ...(patch.gepackt_vorgemerkt !== undefined && {
                gepackt_vorgemerkt: patch.gepackt_vorgemerkt,
              }),
            }
          } else {
            mitreisende[idx] = { ...cur, gepackt: false, gepackt_vorgemerkt: false }
          }
        } else if (patch.gepackt) {
          mitreisende.push({
            mitreisender_id: patch.mitreisenderId,
            mitreisender_name: patch.mitreisenderName ?? '',
            gepackt: true,
          })
        } else if (patch.gepackt_vorgemerkt) {
          mitreisende.push({
            mitreisender_id: patch.mitreisenderId,
            mitreisender_name: patch.mitreisenderName ?? '',
            gepackt: false,
            gepackt_vorgemerkt: true,
          })
        } else {
          return item
        }
        return { ...item, mitreisende }
      })

    case 'gruppe-gepackt':
      return items.map((item) => {
        if (item.id !== patch.id) return item
        const gruppen = [...(item.gruppen ?? [])]
        const idx = gruppen.findIndex((g) => g.gruppe_id === patch.gruppeId)
        if (idx < 0) return item
        const cur = gruppen[idx]!
        if (isVormerkungOnly(patch)) {
          gruppen[idx] = {
            ...cur,
            gepackt_vorgemerkt: patch.gepackt_vorgemerkt,
            ...(patch.gepackt_vorgemerkt_durch !== undefined
              ? { gepackt_vorgemerkt_durch: patch.gepackt_vorgemerkt_durch }
              : {}),
          }
        } else if (patch.gepackt) {
          gruppen[idx] = {
            ...cur,
            gepackt: true,
            ...(patch.gepackt_vorgemerkt !== undefined && {
              gepackt_vorgemerkt: patch.gepackt_vorgemerkt,
            }),
            ...(patch.gepackt_vorgemerkt_durch !== undefined && {
              gepackt_vorgemerkt_durch: patch.gepackt_vorgemerkt_durch,
            }),
          }
        } else {
          gruppen[idx] = {
            ...cur,
            gepackt: false,
            gepackt_vorgemerkt: false,
            gepackt_vorgemerkt_durch: null,
          }
        }
        return { ...item, gruppen }
      })

    default:
      return items
  }
}
