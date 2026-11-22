import { NextRequest, NextResponse } from 'next/server'
import { getDB, getCampingPhotosR2, type CloudflareEnv } from '@/lib/db/client'
import { requireAuth, requireSystemAdmin } from '@/lib/api-auth'
import { normalizeImportBundle, importBackupBundle } from '@/lib/data-backup'
import { isZipMagic, parseBackupZip } from '@/lib/data-backup/backup-zip'
import { legacyNull, parseJsonBody, serverError } from '@/lib/api-handler'
import { z } from 'zod'

// Das Bundle selbst prüft normalizeImportBundle (Struktur, Versionen, Warnungen)
const importSchema = z.object({
  dryRun: z.boolean().nullish().transform(legacyNull),
  bundle: z.unknown(),
})

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireSystemAdmin(auth.userContext)
    if (adminErr) return adminErr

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

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const r2Bucket = await getCampingPhotosR2(env)
    const result = await importBackupBundle(db, bundle, {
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
  } catch (error: unknown) {
    return serverError(error, 'POST /api/admin/data-import')
  }
}
