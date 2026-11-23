import { NextRequest, NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getDB, CloudflareEnv } from '@/lib/db/client'
import { getMitreisendeForVacation } from '@/lib/db/mitreisende'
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
import { requireAuth } from '@/lib/api-auth'
import { canAccessVacation, gepacktRequiresParentApproval } from '@/lib/permissions'
import { z } from 'zod'
import { parseJsonBody, serverError, zId, zText } from '@/lib/api-handler'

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

export async function GET(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const { searchParams } = new URL(request.url)
    const vacationId = searchParams.get('vacationId')

    if (!vacationId) {
      return NextResponse.json({ error: 'vacationId is required' }, { status: 400 })
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const mitreisende = await getMitreisendeForVacation(db, vacationId)
    const ids = mitreisende.map(m => m.id)
    if (!canAccessVacation(auth.userContext, ids)) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }
    const items = await getPackingItems(db, vacationId)

    return NextResponse.json({ success: true, data: items })
  } catch (error: unknown) {
    return serverError(error, 'GET /api/packing-items')
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsed = await parseJsonBody(request, postSchema)
    if (parsed instanceof NextResponse) return parsed
    const body = parsed.data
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

    if (!vacationId) {
      return NextResponse.json({ error: 'vacationId is required' }, { status: 400 })
    }

    const vacationMitreisende = await getMitreisendeForVacation(db, vacationId)
    if (!canAccessVacation(auth.userContext, vacationMitreisende.map(m => m.id))) {
      return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
    }

    const packlisteId = await getPacklisteId(db, vacationId)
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

    const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
    await notifyPackingSyncChange(cfEnv, vacationId)
    await notifyIntegrationChange(cfEnv, vacationId)

    return NextResponse.json({ success: true }, { status: 201 })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/packing-items')
  }
}

export async function PUT(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const parsed = await parseJsonBody(request, putSchema)
    if (parsed instanceof NextResponse) return parsed
    const body = parsed.data
    const { id, gepackt, anzahl, bemerkung, transport_id, gegenstandId, was, kategorieId } = body

    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 })
    }

    const vacationId = await getVacationIdFromPackingItem(db, id)
    if (vacationId) {
      const mitreisende = await getMitreisendeForVacation(db, vacationId)
      if (!canAccessVacation(auth.userContext, mitreisende.map(m => m.id))) {
        return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
      }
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
      const isTempReplace = await isTemporaryPackingEintrag(db, id)
      if (isTempReplace) {
        return NextResponse.json(
          { error: 'Ersatz nur für Einträge aus der Ausrüstung möglich' },
          { status: 400 }
        )
      }
      const nextId = typeof gegenstandId === 'string' ? gegenstandId.trim() : ''
      if (!nextId) {
        return NextResponse.json({ error: 'gegenstandId ist erforderlich' }, { status: 400 })
      }
      const eqRow = await db
        .prepare('SELECT id FROM ausruestungsgegenstaende WHERE id = ? LIMIT 1')
        .bind(nextId)
        .first()
      if (!eqRow) {
        return NextResponse.json({ error: 'Ersatz wurde in der Ausrüstung nicht gefunden' }, { status: 404 })
      }
      const packRow = await db
        .prepare('SELECT packliste_id FROM packlisten_eintraege WHERE id = ? LIMIT 1')
        .bind(id)
        .first<{ packliste_id: string }>()
      if (packRow?.packliste_id) {
        const duplicate = await db
          .prepare(
            'SELECT id FROM packlisten_eintraege WHERE packliste_id = ? AND gegenstand_id = ? AND id != ? LIMIT 1'
          )
          .bind(packRow.packliste_id, nextId, id)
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
      const isTempKat = await isTemporaryPackingEintrag(db, id)
      if (!isTempKat) {
        return NextResponse.json(
          { error: 'Kategorie kann nur bei temporären Einträgen geändert werden' },
          { status: 400 }
        )
      }
      const kid = typeof kategorieId === 'string' ? kategorieId.trim() : ''
      if (!kid) {
        return NextResponse.json({ error: 'Kategorie ist erforderlich' }, { status: 400 })
      }
      const katRow = await db.prepare('SELECT 1 as ok FROM kategorien WHERE id = ? LIMIT 1').bind(kid).first()
      if (!katRow) {
        return NextResponse.json({ error: 'Ungültige Kategorie' }, { status: 400 })
      }
      updates.kategorie_id = kid
    }
    if (was !== undefined) {
      const isTemp = await isTemporaryPackingEintrag(db, id)
      if (!isTemp) {
        return NextResponse.json(
          { error: 'Bezeichnung kann nur bei temporären Einträgen geändert werden' },
          { status: 400 }
        )
      }
      const trimmed = typeof was === 'string' ? was.trim() : ''
      if (!trimmed) {
        return NextResponse.json({ error: 'Bezeichnung darf nicht leer sein' }, { status: 400 })
      }
      updates.was = trimmed
    }
    if (gepackt !== undefined) {
      if (gepacktRequiresParentApproval(auth.userContext)) {
        if (!gepackt) {
          const current = await getPackingItemPauschalVorgemerkt(db, id)
          if (current?.gepackt_vorgemerkt && current.gepackt_vorgemerkt_durch !== auth.userContext.mitreisenderId) {
            return NextResponse.json(
              { error: 'Nur die eigene Vormerkung kann entfernt werden' },
              { status: 403 }
            )
          }
        }
        updates.gepackt_vorgemerkt = gepackt
        updates.gepackt_vorgemerkt_durch = gepackt ? (auth.userContext.mitreisenderId ?? null) : null
      } else {
        updates.gepackt = gepackt
        // Admin: Beim Abhaken auch Vormerkung zurücksetzen
        if (!gepackt) {
          updates.gepackt_vorgemerkt = false
          updates.gepackt_vorgemerkt_durch = null
        }
      }
    }
    const success = await updatePackingItem(db, id, updates)

    if (!success && gegenstandId !== undefined) {
      return NextResponse.json(
        { error: 'Ersatz konnte nicht übernommen werden' },
        { status: 400 }
      )
    }

    if (success && vacationId) {
      const cfEnv = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      const onlyGepacktToggle =
        gepackt !== undefined &&
        anzahl === undefined &&
        bemerkung === undefined &&
        transport_id === undefined &&
        gegenstandId === undefined &&
        was === undefined &&
        kategorieId === undefined

      if (onlyGepacktToggle) {
        const useVorgemerkt = gepacktRequiresParentApproval(auth.userContext)
        await notifyPackingSyncChange(cfEnv, vacationId, {
          type: 'packing-patch',
          patches: [
            useVorgemerkt
              ? {
                  op: 'item-gepackt',
                  id,
                  gepackt: false,
                  gepackt_vorgemerkt: gepackt,
                  gepackt_vorgemerkt_durch: gepackt
                    ? (auth.userContext.mitreisenderId ?? null)
                    : null,
                }
              : // Ohne Vormerkungsfelder: `gepackt: false` + `gepackt_vorgemerkt` wäre für
                // Clients eine reine Vormerkungs-Änderung. Entpacken löscht die Vormerkung
                // clientseitig ohnehin mit (siehe applyPackingSyncPatches).
                { op: 'item-gepackt', id, gepackt },
          ],
        })
        if (!useVorgemerkt) {
          await notifyIntegrationChange(cfEnv, vacationId, {
            packedDelta: gepackt ? 1 : -1,
          })
        }
      } else {
        await notifyPackingSyncChange(cfEnv, vacationId)
        await notifyIntegrationChange(cfEnv, vacationId)
      }
    }

    return NextResponse.json({ success: true, data: success })
  } catch (error: unknown) {
    return serverError(error, 'PUT /api/packing-items')
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 })
    }

    const vacationId = await getVacationIdFromPackingItem(db, id)
    if (vacationId) {
      const mitreisende = await getMitreisendeForVacation(db, vacationId)
      if (!canAccessVacation(auth.userContext, mitreisende.map(m => m.id))) {
        return NextResponse.json({ error: 'Keine Berechtigung' }, { status: 403 })
      }
    }
    const success = await deletePackingItem(db, id)

    if (!success) {
      return NextResponse.json({ error: 'Failed to delete packing item' }, { status: 400 })
    }

    if (vacationId) {
      const env = (await getCloudflareContext({ async: true })).env as unknown as CloudflareEnv
      await notifyPackingSyncChange(env, vacationId)
      await notifyIntegrationChange(env, vacationId)
    }

    return NextResponse.json({ success: true })
  } catch (error: unknown) {
    return serverError(error, 'DELETE /api/packing-items')
  }
}
