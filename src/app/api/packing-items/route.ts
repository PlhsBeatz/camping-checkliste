import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import type { CloudflareEnv } from '@/lib/db/client'
import {
  getPackingItems,
  updatePackingItem,
  addPackingItem,
  addTemporaryPackingItem,
  deletePackingItem,
  getPacklisteId,
  getVacationIdFromPackingItem,
  getPackingItemPauschalVorgemerkt,
} from '@/lib/db/packing'
import { isTemporaryPackingEintrag } from '@/lib/db/packing-mitreisende'
import { notifyPackingSyncChange } from '@/lib/packing-sync'
import { notifyIntegrationChange } from '@/lib/integration-events'
import { gepacktRequiresParentApproval } from '@/lib/permissions'
import { z } from 'zod'
import { withAuth, zId, zOptId, zText } from '@/lib/api-handler'
import { requireUrlaubZugriff } from '@/lib/vacation-access'
import { requireEntfernenErlaubt } from '@/lib/packliste-entfernen'

const zAnzahl = z.number().min(0).max(100_000)
const zOptionalId = z.string().trim().max(100)

const postSchema = z.object({
  vacationId: zId,
  gegenstandId: zOptionalId.optional(),
  anzahl: zAnzahl.nullish(),
  bemerkung: zText(2000).nullish(),
  transportId: zOptionalId.nullish(),
  /**
   * Mitreisende können als IDs oder als `{ id, anzahl }` übergeben werden.
   * Letzteres setzt eine Pro-Person-Anzahl
   * (`packlisten_eintrag_mitreisende.anzahl`). Für temporäre Einträge wird
   * nur die ID ausgewertet.
   */
  mitreisende: z
    .array(z.union([zId, z.object({ id: zId, anzahl: zAnzahl.nullish() })]))
    .max(200)
    .optional(),
  temporary: z.boolean().optional(),
  was: zText(300).optional(),
  kategorieId: zOptionalId.optional(),
  pauschalGruppenModus: z.enum(['offen', 'einmal', 'pro_gruppe', 'ausgewaehlte_gruppen']).optional(),
})

const putSchema = z.object({
  id: zId,
  gepackt: z.boolean().optional(),
  // Leere Eingabe kommt als null – wie „nicht ändern“ behandeln
  anzahl: zAnzahl.nullish().transform((v) => v ?? undefined),
  bemerkung: zText(2000).nullable().optional(),
  transport_id: zOptionalId.nullable().optional(),
  /** Ausgemusterten Gegenstand durch Nachfolger ersetzen */
  gegenstandId: zOptionalId.optional(),
  /** Umbenennen nur bei temporären Packlisteneinträgen */
  was: zText(300).optional(),
  kategorieId: zOptionalId.optional(),
})

const getQuery = z.object({ vacationId: zOptId.optional() })
const deleteQuery = z.object({ id: zOptId.optional() })

async function cloudflareEnv(): Promise<CloudflareEnv> {
  return (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
}

export const GET = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const vacationId = query.vacationId
    if (!vacationId) {
      return NextResponse.json({ error: 'vacationId is required' }, { status: 400 })
    }

    await requireUrlaubZugriff(db, userContext, vacationId)
    const items = await getPackingItems(db, tenant.id, vacationId)

    return NextResponse.json({ success: true, data: items })
  },
  { route: 'GET /api/packing-items', query: getQuery }
)

export const POST = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const {
      vacationId,
      gegenstandId,
      anzahl,
      bemerkung,
      transportId,
      mitreisende,
      temporary,
      was,
      kategorieId,
      pauschalGruppenModus,
    } = body

    await requireUrlaubZugriff(db, userContext, vacationId)

    const packlisteId = await getPacklisteId(db, tenant.id, vacationId)
    if (!packlisteId) {
      return NextResponse.json({ error: 'Packliste not found' }, { status: 404 })
    }

    let itemId: string | null

    if (temporary && was != null && was.trim() !== '' && kategorieId) {
      // Temporäre Einträge unterstützen keine Pro-Person-Anzahl –
      // auf reine IDs normalisieren.
      const mitreisendeIds = (mitreisende ?? []).map((m) => (typeof m === 'string' ? m : m.id))
      itemId = await addTemporaryPackingItem(
        db,
        tenant.id,
        packlisteId,
        was.trim(),
        kategorieId,
        anzahl ?? 1,
        bemerkung,
        transportId,
        mitreisendeIds,
        pauschalGruppenModus ?? 'einmal'
      )
    } else if (gegenstandId) {
      itemId = await addPackingItem(
        db,
        tenant.id,
        packlisteId,
        gegenstandId,
        anzahl || 1,
        bemerkung,
        transportId,
        mitreisende,
        pauschalGruppenModus ?? 'einmal'
      )
    } else {
      return NextResponse.json({ error: 'gegenstandId or (temporary, was, kategorieId) required' }, { status: 400 })
    }

    if (!itemId) {
      return NextResponse.json({ error: 'Failed to add packing item' }, { status: 400 })
    }

    const cfEnv = await cloudflareEnv()
    await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
    await notifyIntegrationChange(cfEnv, tenant.id, vacationId)

    return NextResponse.json({ success: true }, { status: 201 })
  },
  { route: 'POST /api/packing-items', schema: postSchema }
)

export const PUT = withAuth(
  async ({ db, body, userContext, tenant }) => {
    const { id, gepackt, anzahl, bemerkung, transport_id, gegenstandId, was, kategorieId } = body

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, id)
    if (vacationId) {
      await requireUrlaubZugriff(db, userContext, vacationId)
    }

    const updates: {
      gepackt?: boolean
      gepackt_vorgemerkt?: boolean
      gepackt_vorgemerkt_durch?: string | null
      anzahl?: number
      bemerkung?: string | null
      transport_id?: string | null
      gegenstand_id?: string
      was?: string | null
      kategorie_id?: string | null
    } = {}
    if (anzahl !== undefined) updates.anzahl = anzahl
    if (bemerkung !== undefined) updates.bemerkung = bemerkung
    if (transport_id !== undefined) updates.transport_id = transport_id

    if (gegenstandId !== undefined) {
      const isTempReplace = await isTemporaryPackingEintrag(db, tenant.id, id)
      if (isTempReplace) {
        return NextResponse.json(
          { error: 'Ersatz nur für Einträge aus der Ausrüstung möglich' },
          { status: 400 }
        )
      }
      const nextId = gegenstandId.trim()
      if (!nextId) {
        return NextResponse.json({ error: 'gegenstandId ist erforderlich' }, { status: 400 })
      }
      const eqRow = await db
        .prepare('SELECT id FROM ausruestungsgegenstaende WHERE id = ? AND mandant_id = ? LIMIT 1')
        .bind(nextId, tenant.id)
        .first()
      if (!eqRow) {
        return NextResponse.json({ error: 'Ersatz wurde in der Ausrüstung nicht gefunden' }, { status: 404 })
      }
      const packRow = await db
        .prepare('SELECT packliste_id FROM packlisten_eintraege WHERE id = ? AND mandant_id = ? LIMIT 1')
        .bind(id, tenant.id)
        .first<{ packliste_id: string }>()
      if (packRow?.packliste_id) {
        const duplicate = await db
          .prepare(
            'SELECT id FROM packlisten_eintraege WHERE packliste_id = ? AND mandant_id = ? AND gegenstand_id = ? AND id != ? LIMIT 1'
          )
          .bind(packRow.packliste_id, tenant.id, nextId, id)
          .first()
        if (duplicate) {
          return NextResponse.json(
            { error: 'Ersatz ist bereits auf der Packliste. Diesen Eintrag entfernen.' },
            { status: 409 }
          )
        }
      }
      updates.gegenstand_id = nextId
    }

    if (kategorieId !== undefined) {
      const isTempKat = await isTemporaryPackingEintrag(db, tenant.id, id)
      if (!isTempKat) {
        return NextResponse.json(
          { error: 'Kategorie kann nur bei temporären Einträgen geändert werden' },
          { status: 400 }
        )
      }
      const kid = kategorieId.trim()
      if (!kid) {
        return NextResponse.json({ error: 'Kategorie ist erforderlich' }, { status: 400 })
      }
      const katRow = await db
        .prepare('SELECT 1 as ok FROM kategorien WHERE id = ? AND mandant_id = ? LIMIT 1')
        .bind(kid, tenant.id)
        .first()
      if (!katRow) {
        return NextResponse.json({ error: 'Ungültige Kategorie' }, { status: 400 })
      }
      updates.kategorie_id = kid
    }
    if (was !== undefined) {
      const isTemp = await isTemporaryPackingEintrag(db, tenant.id, id)
      if (!isTemp) {
        return NextResponse.json(
          { error: 'Bezeichnung kann nur bei temporären Einträgen geändert werden' },
          { status: 400 }
        )
      }
      const trimmed = was.trim()
      if (!trimmed) {
        return NextResponse.json({ error: 'Bezeichnung darf nicht leer sein' }, { status: 400 })
      }
      updates.was = trimmed
    }
    if (gepackt !== undefined) {
      if (gepacktRequiresParentApproval(userContext)) {
        if (!gepackt) {
          const current = await getPackingItemPauschalVorgemerkt(db, tenant.id, id)
          if (current?.gepackt_vorgemerkt && current.gepackt_vorgemerkt_durch !== userContext.mitreisenderId) {
            return NextResponse.json(
              { error: 'Nur die eigene Vormerkung kann entfernt werden' },
              { status: 403 }
            )
          }
        }
        updates.gepackt_vorgemerkt = gepackt
        updates.gepackt_vorgemerkt_durch = gepackt ? (userContext.mitreisenderId ?? null) : null
      } else {
        updates.gepackt = gepackt
        // Admin: Beim Abhaken auch Vormerkung zurücksetzen
        if (!gepackt) {
          updates.gepackt_vorgemerkt = false
          updates.gepackt_vorgemerkt_durch = null
        }
      }
    }
    const success = await updatePackingItem(db, tenant.id, id, updates)

    if (!success && gegenstandId !== undefined) {
      return NextResponse.json(
        { error: 'Ersatz konnte nicht übernommen werden' },
        { status: 400 }
      )
    }

    if (success && vacationId) {
      const cfEnv = await cloudflareEnv()
      const onlyGepacktToggle =
        gepackt !== undefined &&
        anzahl === undefined &&
        bemerkung === undefined &&
        transport_id === undefined &&
        gegenstandId === undefined &&
        was === undefined &&
        kategorieId === undefined

      if (onlyGepacktToggle) {
        const useVorgemerkt = gepacktRequiresParentApproval(userContext)
        await notifyPackingSyncChange(cfEnv, tenant.id, vacationId, {
          type: 'packing-patch',
          patches: [
            useVorgemerkt
              ? {
                  op: 'item-gepackt',
                  id,
                  gepackt: false,
                  gepackt_vorgemerkt: gepackt,
                  gepackt_vorgemerkt_durch: gepackt ? (userContext.mitreisenderId ?? null) : null,
                }
              : // Ohne Vormerkungsfelder: `gepackt: false` + `gepackt_vorgemerkt` wäre für
                // Clients eine reine Vormerkungs-Änderung. Entpacken löscht die Vormerkung
                // clientseitig ohnehin mit (siehe applyPackingSyncPatches).
                { op: 'item-gepackt', id, gepackt },
          ],
        })
        if (!useVorgemerkt) {
          await notifyIntegrationChange(cfEnv, tenant.id, vacationId, {
            packedDelta: gepackt ? 1 : -1,
          })
        }
      } else {
        await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
        await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
      }
    }

    return NextResponse.json({ success: true, data: success })
  },
  { route: 'PUT /api/packing-items', schema: putSchema }
)

export const DELETE = withAuth(
  async ({ db, query, userContext, tenant }) => {
    const id = query.id
    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 })
    }

    const vacationId = await getVacationIdFromPackingItem(db, tenant.id, id)
    // Unbekannt oder anderes Team: wie bereits gelöscht behandeln (Offline-Queue wiederholt Löschungen)
    if (!vacationId) {
      return NextResponse.json({ success: true })
    }
    await requireUrlaubZugriff(db, userContext, vacationId)
    await requireEntfernenErlaubt(db, userContext, tenant.id, vacationId, { eintraege: [id] })
    const success = await deletePackingItem(db, tenant.id, id)

    if (!success) {
      return NextResponse.json({ error: 'Failed to delete packing item' }, { status: 400 })
    }

    if (vacationId) {
      const cfEnv = await cloudflareEnv()
      await notifyPackingSyncChange(cfEnv, tenant.id, vacationId)
      await notifyIntegrationChange(cfEnv, tenant.id, vacationId)
    }

    return NextResponse.json({ success: true })
  },
  { route: 'DELETE /api/packing-items', query: deleteQuery }
)
