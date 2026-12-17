import { NextResponse } from 'next/server'
import { getCampingPhotosR2 } from '@/lib/db/client'
import { normalizeImportBundle, importBackupBundle } from '@/lib/data-backup'
import { isZipMagic, parseBackupZip } from '@/lib/data-backup/backup-zip'
import { legacyNull, parseJsonBody, withAuth } from '@/lib/api-handler'
import { requireManageBackups } from '@/lib/api-auth'
import { z } from 'zod'

// Das Bundle selbst prüft normalizeImportBundle (Struktur, Versionen, Warnungen)
const importSchema = z.object({
  dryRun: z.boolean().nullish().transform(legacyNull),
  bundle: z.unknown(),
})

/** Body ist multipart (ZIP/JSON-Datei) oder JSON – daher kein `schema` in withAuth */
export const POST = withAuth(
  async ({ request, db, env, tenant }) => {
    const contentType = request.headers.get('content-type') || ''

    let dryRun = false
    let bundle: Awaited<ReturnType<typeof normalizeImportBundle>>['bundle']
    let normWarnings: string[] = []
    let r2FilesFromZip: Map<string, Uint8Array> | undefined

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData()
      dryRun = form.get('dryRun') === 'true'
      const file = form.get('file')
      if (!file || !(file instanceof File)) {
        return NextResponse.json({ error: 'Datei fehlt' }, { status: 400 })
      }
      const buf = new Uint8Array(await file.arrayBuffer())
      if (isZipMagic(buf)) {
        try {
          const parsed = parseBackupZip(buf)
          normWarnings = [...parsed.parseWarnings, ...parsed.warningsFromZip]
          const n = normalizeImportBundle(parsed.rawBundle)
          bundle = n.bundle
          normWarnings.push(...n.warnings)
          if (parsed.r2Files.size > 0) r2FilesFromZip = parsed.r2Files
        } catch (e) {
          return NextResponse.json(
            { error: e instanceof Error ? e.message : String(e) },
            { status: 400 }
          )
        }
      } else {
        let raw: unknown
        try {
          raw = JSON.parse(new TextDecoder('utf-8', { fatal: false }).decode(buf))
        } catch (e) {
          return NextResponse.json(
            { error: `Kein ZIP und kein gültiges JSON: ${e instanceof Error ? e.message : String(e)}` },
            { status: 400 }
          )
        }
        try {
          const n = normalizeImportBundle(raw)
          bundle = n.bundle
          normWarnings = n.warnings
        } catch (e) {
          return NextResponse.json(
            { error: e instanceof Error ? e.message : String(e) },
            { status: 400 }
          )
        }
      }
    } else {
      const parsedBody = await parseJsonBody(request, importSchema)
      if (parsedBody instanceof NextResponse) return parsedBody
      const body = parsedBody.data

      dryRun = body.dryRun === true
      const rawBundle = body.bundle
      try {
        const n = normalizeImportBundle(rawBundle)
        bundle = n.bundle
        normWarnings = n.warnings
      } catch (e) {
        return NextResponse.json(
          { error: e instanceof Error ? e.message : String(e) },
          { status: 400 }
        )
      }
    }

    const r2Bucket = await getCampingPhotosR2(env)
    // Nur ins aktive Team (#407)
    const result = await importBackupBundle(db, { mandantId: tenant.id }, bundle, {
      dryRun,
      mode: 'mergeById',
      r2Bucket,
      r2FilesFromZip,
    })
    result.warnings.unshift(...normWarnings)

    return NextResponse.json({
      success: result.errors.length === 0,
      data: result,
    })
  },
  { route: 'POST /api/admin/data-import', permission: requireManageBackups }
)
