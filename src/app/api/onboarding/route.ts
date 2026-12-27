import { NextResponse } from 'next/server'
import { z } from 'zod'
import { ApiError, withAuth, zId, zIdList, zRequiredText, zText, zWeight } from '@/lib/api-handler'
import { ladeEinrichtung, speichereFahrzeuge, speicherePersonen, speichereReiseart } from '@/lib/db/einrichtung'
import { importiereStarterAusruestung, onboardingUeberspringen } from '@/lib/db/starter-ausruestung'
import { transportVerweiseImTeam } from '@/lib/db/transport'
import { FAHRZEUGROLLEN, MAX_PERSONEN } from '@/lib/einrichtung'
import { DETAILGRADE, REISEARTEN, waehleStarterAusruestung } from '@/lib/katalog/starter-katalog'

const schema = z.discriminatedUnion('aktion', [
  z.object({ aktion: z.literal('reiseart'), reiseart: z.enum(REISEARTEN) }),
  z.object({
    aktion: z.literal('personen'),
    haushaltName: zRequiredText(100),
    personen: z.array(z.object({ id: zId, name: zRequiredText(100), kind: z.boolean() })).min(1).max(MAX_PERSONEN),
    entfernt: zIdList(200),
  }),
  z.object({
    aktion: z.literal('fahrzeuge'),
    fahrzeuge: z
      .array(
        z
          .object({
            rolle: z.enum(FAHRZEUGROLLEN),
            name: zRequiredText(100),
            zulGesamtgewicht: zWeight.positive(),
            eigengewicht: zWeight,
          })
          .refine((f) => f.eigengewicht <= f.zulGesamtgewicht, {
            message: 'Das Leergewicht ist höher als das zulässige Gesamtgewicht',
            path: ['eigengewicht'],
          })
      )
      .min(1)
      .max(FAHRZEUGROLLEN.length),
    geschaetzt: z.boolean(),
  }),
  z.object({
    aktion: z.literal('importieren'),
    reiseart: z.enum(REISEARTEN),
    detailgrad: z.enum(DETAILGRADE),
    // Fehlen bei Clients vor dem Assistenten: dann alles übernehmen, ohne Packort
    bereiche: z.array(zText(50)).min(1).max(50).optional(),
    nurKategorien: z.boolean().optional(),
    immerDabei: z.boolean().optional(),
    transportId: zId.nullable().optional(),
  }),
  z.object({ aktion: z.literal('ueberspringen') }),
])

/** Stand der Einrichtung – zum Fortsetzen an derselben Stelle */
export const GET = withAuth(
  async ({ db, tenant }) => NextResponse.json({ success: true, data: await ladeEinrichtung(db, tenant.id) }),
  { route: 'GET /api/onboarding', role: 'admin' }
)

/**
 * Einrichtungsassistent (#256): je Schritt eine Aktion. `importieren` und `ueberspringen` schließen die
 * Einrichtung ab, danach sind die übrigen Schritte gesperrt – Änderungen laufen dann über die Einstellungen.
 */
export const POST = withAuth(
  async ({ db, body, tenant }) => {
    if (body.aktion === 'ueberspringen') {
      await onboardingUeberspringen(db, tenant.id)
      return NextResponse.json({ success: true, data: { angelegt: 0 } })
    }
    if (body.aktion === 'importieren') {
      if (!(await transportVerweiseImTeam(db, tenant.id, [body.transportId]))) {
        throw new ApiError(404, 'not_found', 'Transportmittel nicht gefunden')
      }
      const auswahl = waehleStarterAusruestung(body.reiseart, body.detailgrad).filter(
        (a) => !body.bereiche || body.bereiche.includes(a.hauptkategorie.id)
      )
      const angelegt = await importiereStarterAusruestung(db, tenant.id, auswahl, {
        nurKategorien: body.nurKategorien,
        immerDabei: body.immerDabei,
        transportId: body.transportId,
      })
      return NextResponse.json({ success: true, data: { angelegt } })
    }

    if (!tenant.onboardingOffen) throw new ApiError(409, 'conflict', 'Die Einrichtung ist bereits abgeschlossen')
    if (body.aktion === 'reiseart') await speichereReiseart(db, tenant.id, body.reiseart)
    else if (body.aktion === 'personen') await speicherePersonen(db, tenant.id, body)
    else await speichereFahrzeuge(db, tenant.id, body)
    return NextResponse.json({ success: true, data: await ladeEinrichtung(db, tenant.id) })
  },
  { route: 'POST /api/onboarding', schema, role: 'admin' }
)
