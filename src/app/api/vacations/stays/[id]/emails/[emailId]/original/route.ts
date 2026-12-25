import { getStayEmailOriginal } from '@/lib/booking-db'
import { ApiError, withAuth } from '@/lib/api-handler'
import { MAIL_NICHT_GEFUNDEN, mailOriginalAntwort } from '@/lib/mail-original-antwort'
import { requireUrlaubZugriff } from '@/lib/vacation-access'

/** Original einer zugeordneten Buchungsmail (#201) – Rechte wie bei der Mailliste des Aufenthalts */
export const GET = withAuth<{ id: string; emailId: string }>(
  async ({ db, env, params, userContext, tenant }) => {
    // Eine Abfrage für Station, Mail und Schlüssel; ohne Zugriff auf den Urlaub wie unbekannt (404)
    const mail = await getStayEmailOriginal(db, tenant.id, params.id, params.emailId)
    if (!mail) throw new ApiError(404, 'not_found', MAIL_NICHT_GEFUNDEN)
    await requireUrlaubZugriff(db, userContext, mail.urlaub_id)
    return mailOriginalAntwort(env, tenant.id, mail.r2_object_key)
  },
  { route: 'GET /api/vacations/stays/[id]/emails/[emailId]/original' }
)
