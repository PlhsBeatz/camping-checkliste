import { NextRequest, NextResponse } from 'next/server'
import { getDB, getCampingPhotosR2, type CloudflareEnv } from '@/lib/db/client'
import { requireAuth, requireSystemAdmin } from '@/lib/api-auth'
import { buildBackupBundle, type BackupPreset, type ExportOptions } from '@/lib/data-backup'
import { buildBackupZipBuffer } from '@/lib/data-backup/backup-zip'
import { legacyNull, parseJsonBody, serverError } from '@/lib/api-handler'
import { z } from 'zod'

// Einzelwerte werden unten zusätzlich tolerant normalisiert (parsePresets & Co.)
const exportSchema = z.object({
  presets: z.unknown().nullish().transform(legacyNull),
  vacationIds: z.array(z.unknown()).max(1000).nullish().transform(legacyNull),
  autoClosure: z.boolean().nullish().transform(legacyNull),
  includeAuth: z.boolean().nullish().transform(legacyNull),
  includeR2Photos: z.boolean().nullish().transform(legacyNull),
  r2PhotoBatchOffset: z.unknown().nullish().transform(legacyNull),
  r2PhotoBatchLimit: z.unknown().nullish().transform(legacyNull),
})

function parsePresets(v: unknown): BackupPreset[] | undefined {
  if (!Array.isArray(v)) return undefined
  const allowed: BackupPreset[] = [
    'referenceCore',
    'equipment',
    'referenceStammdaten',
    'vacations',
    'places',
    'toolsChecklists',
    'wartung',
    'auth',
  ]
  const out: BackupPreset[] = []
  for (const x of v) {
    if (typeof x === 'string' && (allowed as string[]).includes(x)) out.push(x as BackupPreset)
  }
  return out.length ? out : undefined
}

function optionalNonNegativeInt(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && Math.floor(v) === v) return v
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Math.floor(Number(v))
    if (Number.isFinite(n) && n >= 0) return n
  }
  return undefined
}

/** Optional Batchgröße (R2); moderates Maximum gegen Missbrauch */
function optionalR2BatchLimit(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const n = Math.floor(v)
    if (n >= 1) return Math.min(n, 500)
    return undefined
  }
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Math.floor(Number(v))
    if (Number.isFinite(n) && n >= 1) return Math.min(n, 500)
  }
  return undefined
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuth(request)
    if (auth instanceof NextResponse) return auth
    const adminErr = requireSystemAdmin(auth.userContext)
    if (adminErr) return adminErr

    const parsedBody = await parseJsonBody(request, exportSchema)
    if (parsedBody instanceof NextResponse) return parsedBody
    const body = parsedBody.data

    const options: ExportOptions = {
      presets: parsePresets(body.presets),
      vacationIds: Array.isArray(body.vacationIds)
        ? body.vacationIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
        : undefined,
      autoClosure: body.autoClosure === false ? false : true,
      includeAuth: body.includeAuth === true,
      includeR2Photos: body.includeR2Photos === true,
      r2PhotoBatchOffset: optionalNonNegativeInt(body.r2PhotoBatchOffset),
      r2PhotoBatchLimit: optionalR2BatchLimit(body.r2PhotoBatchLimit),
    }

    const env = process.env as unknown as CloudflareEnv
    const db = await getDB(env)
    const r2Bucket = await getCampingPhotosR2(env)
    const { bundle, warnings, r2PhotoFiles, deliverZipArchive, r2ZipBatch } = await buildBackupBundle(
      db,
      options,
      { r2Bucket }
    )

    if (deliverZipArchive === true) {
      const zipBuf = await buildBackupZipBuffer({
        bundle,
        warnings,
        r2Files: (r2PhotoFiles ?? []).map((f) => ({ key: f.key, data: f.data })),
        ...(r2ZipBatch ? { r2Batch: r2ZipBatch } : {}),
      })
      const ts = new Date().toISOString().slice(0, 19).replace(/:/g, '-')
      const teil =
        r2ZipBatch !== undefined && r2ZipBatch.offset > 0 ? `-teil-${r2ZipBatch.offset}` : ''
      const filename = `camping-backup-${ts}${teil}.zip`
      return new NextResponse(new Blob([new Uint8Array(zipBuf)]), {
        status: 200,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${filename}"`,
        },
      })
    }

    return NextResponse.json({ success: true, data: bundle, warnings })
  } catch (error: unknown) {
    return serverError(error, 'POST /api/admin/data-export')
  }
}
