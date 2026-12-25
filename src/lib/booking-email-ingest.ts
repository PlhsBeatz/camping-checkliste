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

/** Original im Team-Bereich ablegen (zweiter Versuch bei Fehler); `null`, wenn es nicht gespeichert ist */
async function sichereOriginal(
  bucket: R2Bucket | undefined,
  mandantId: string,
  id: string,
  raw: ArrayBuffer
): Promise<string | null> {
  const kontext = { handler: 'email', mandantId, importId: id, bytes: raw.byteLength }
  if (!bucket || raw.byteLength > BOOKING_EML_MAX_R2_BYTES) {
    logger.error('Original der Buchungsmail nicht gespeichert: R2-Binding fehlt oder Mail zu groß', undefined, kontext)
    return null
  }
  const key = teamR2Key(mandantId, `booking-eml/${id}.eml`)
  for (let versuch = 1; ; versuch++) {
    try {
      await bucket.put(key, raw, { httpMetadata: { contentType: 'message/rfc822' } })
      return key
    } catch (error) {
      if (versuch < 2) continue
      logger.error('Original der Buchungsmail nicht gespeichert', error, kontext)
      return null
    }
  }
}

export async function ingestBookingEmail(
  message: ForwardableEmailMessage,
  env: { DB: D1Database; CAMPING_PHOTOS?: R2Bucket }
): Promise<'importiert' | 'abgelehnt'> {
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

  // Erst sichern, dann auswerten (#201): Bricht die Auswertung ab (Fehler, CPU-Limit), sind Original
  // und Eintrag schon gespeichert und die Mail bleibt lesbar.
  const rawBuffer = await new Response(message.raw).arrayBuffer()
  const headerSubject = decodeMimeHeaderValue(message.headers.get('subject'))
  const id = crypto.randomUUID()
  const key = await sichereOriginal(env.CAMPING_PHOTOS, mandantId, id, rawBuffer)

  try {
    await env.DB.prepare(
      `INSERT INTO booking_import_pending (
        id, mandant_id, status, quelle, betreff, absender, empfangen_am, message_id, r2_object_key
      ) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        id,
        mandantId,
        'email_forward',
        headerSubject || null,
        message.from,
        new Date().toISOString(),
        message.headers.get('message-id') ?? null,
        key
      )
      .run()
  } catch (error) {
    // Ohne Eintrag wäre die Datei unauffindbar
    if (key) await env.CAMPING_PHOTOS?.delete(key).catch(() => undefined)
    throw error
  }

  try {
    const { text, html, subject: extractedSubject } = await extractEmailBodies(rawBuffer, headerSubject)
    const subject = extractedSubject ?? headerSubject
    const plainBody = text || stripHtml(html)
    await env.DB.prepare(
      `UPDATE booking_import_pending
       SET betreff = ?, inhalt_text = ?, parsed_fields_json = ?, updated_at = datetime('now')
       WHERE id = ? AND mandant_id = ?`
    )
      .bind(
        subject || null,
        truncateText(prepareBookingText(plainBody, subject)),
        JSON.stringify(parseBookingEmail(plainBody, subject)),
        id,
        mandantId
      )
      .run()
  } catch (error) {
    logger.error('Buchungsmail gespeichert, Auswertung fehlgeschlagen', error, { handler: 'email', mandantId, importId: id })
  }
  return 'importiert'
}
