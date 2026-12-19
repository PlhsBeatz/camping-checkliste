/**
 * Minimaler E-Mail-Ingest für den Worker – ohne schwere DB-/Matcher-Imports.
 * Verhindert Worker Error 1102 (CPU-Limit) bei Mails mit großen Anhängen.
 */

import { parseBookingEmail, stripHtml, prepareBookingText } from './booking-email-parser'
import { decodeMimeHeaderValue } from './booking-email-headers'
import {
  BOOKING_EML_MAX_R2_BYTES,
  extractEmailBodies,
} from './booking-email-extract'
import { logger } from './logger'
import { teamR2Key } from './r2-team'
import { wirksameModule } from './db/module'
import { absenderDomain, ordneBuchungsmailZu, zaehleVerworfeneBuchungsmail } from './booking-email-absender'

const MAX_TEXT_LEN = 8000

function truncateText(text: string | null | undefined): string | null {
  if (!text) return null
  const t = text.trim()
  if (t.length <= MAX_TEXT_LEN) return t
  return t.slice(0, MAX_TEXT_LEN)
}

export async function ingestBookingEmail(
  message: ForwardableEmailMessage,
  env: { DB: D1Database; CAMPING_PHOTOS?: R2Bucket }
): Promise<'importiert' | 'abgelehnt'> {
  try {
    // Absenderprüfung (#353) vor dem Lesen der Mail – unbekannte Absender lösen weder
    // Speicher- noch KI-Kosten aus. Verworfen wird still (kein Bounce, der die Adresse bestätigt).
    // Das Team kommt aus dem Token der Empfängeradresse (#409), bei der alten Adresse aus dem Absender.
    const headerFrom = message.headers.get('from')
    const zuordnung = await ordneBuchungsmailZu(env.DB, message.to, [message.from, headerFrom])
    if (!zuordnung.ok) {
      const kopfDomain = absenderDomain(headerFrom)
      const umschlagDomain = absenderDomain(message.from)
      logger.warn(
        zuordnung.grund === 'token_unbekannt'
          ? 'Buchungsmail an unbekannte Team-Adresse verworfen'
          : 'Buchungsmail von unbekanntem bzw. mehrdeutigem Absender verworfen',
        undefined,
        { handler: 'email', umschlagDomain, kopfDomain, mandantId: zuordnung.zaehlenIn }
      )
      if (zuordnung.zaehlenIn) {
        try {
          await zaehleVerworfeneBuchungsmail(env.DB, kopfDomain ?? umschlagDomain, zuordnung.zaehlenIn)
        } catch (err) {
          logger.warn('Zähler verworfener Buchungsmails nicht aktualisiert', err, { handler: 'email' })
        }
      }
      return 'abgelehnt'
    }
    const mandantId = zuordnung.mandantId
    // Modul „Buchungsimport“ im Team aus oder gesperrt (#255): still verwerfen, keine Speicher-/KI-Kosten
    if (!(await wirksameModule(env.DB, mandantId)).has('buchungsimport')) {
      logger.warn('Buchungsmail verworfen – Modul Buchungsimport im Team aus', undefined, { handler: 'email', mandantId })
      return 'abgelehnt'
    }

    const rawBuffer = await new Response(message.raw).arrayBuffer()
    const headerSubject = decodeMimeHeaderValue(message.headers.get('subject'))

    const { text, html, subject: extractedSubject } = await extractEmailBodies(
      rawBuffer,
      headerSubject
    )
    const subject = extractedSubject ?? headerSubject
    const plainBody = text || stripHtml(html)
    const inhalt = prepareBookingText(plainBody, subject)
    const messageId = message.headers.get('message-id')

    const parsed = parseBookingEmail(plainBody, subject)
    const id = crypto.randomUUID()
    const parsedJson = JSON.stringify(parsed)

    await env.DB.prepare(
      `INSERT INTO booking_import_pending (
        id, mandant_id, status, quelle, betreff, absender, empfangen_am, inhalt_text,
        message_id, parsed_fields_json, vorgeschlagener_urlaub_id
      ) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        mandantId,
        'email_forward',
        subject || null,
        message.from,
        new Date().toISOString(),
        truncateText(inhalt),
        messageId ?? null,
        parsedJson,
        null
      )
      .run()

    if (env.CAMPING_PHOTOS && rawBuffer.byteLength <= BOOKING_EML_MAX_R2_BYTES) {
      try {
        const key = teamR2Key(mandantId, `booking-eml/${id}.eml`)
        await env.CAMPING_PHOTOS.put(key, rawBuffer, {
          httpMetadata: { contentType: 'message/rfc822' },
        })
        await env.DB.prepare(
          `UPDATE booking_import_pending SET r2_object_key = ?, updated_at = datetime('now')
           WHERE id = ? AND mandant_id = ?`
        )
          .bind(key, id, mandantId)
          .run()
      } catch (e) {
        console.warn('R2 eml store failed:', e)
      }
    }
    return 'importiert'
  } catch (error) {
    console.error('ingestBookingEmail failed:', error)
    throw error
  }
}
