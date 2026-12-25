import { getBookingImportPending } from '@/lib/booking-db'
import { requireManageBookingImports } from '@/lib/api-auth'
import { ApiError, withAuth } from '@/lib/api-handler'
import { MAIL_NICHT_GEFUNDEN, mailOriginalAntwort } from '@/lib/mail-original-antwort'

/** Original einer noch nicht zugeordneten Buchungsmail (#201) – Rechte wie beim Import-Dialog */
export const GET = withAuth<{ id: string }>(
  async ({ db, env, params, tenant }) => {
    const pending = await getBookingImportPending(db, tenant.id, params.id)
    // Zugeordnete Mails laufen über den Aufenthalt (Urlaubszugriff)
    if (!pending || pending.status !== 'pending') throw new ApiError(404, 'not_found', MAIL_NICHT_GEFUNDEN)
    return mailOriginalAntwort(env, tenant.id, pending.r2_object_key)
  },
  { modul: 'buchungsimport', route: 'GET /api/booking-import/[id]/original', permission: requireManageBookingImports }
)
