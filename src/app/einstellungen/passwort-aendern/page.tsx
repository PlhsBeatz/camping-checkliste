'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState, useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth-provider'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { PASSWORD_MIN_LENGTH } from '@/lib/password-policy'

/** Meldungen für Pflicht-/Abgleich-Fehler; „Mindestens n Zeichen“ kommt aus der zentralen zod-Map */
type SchemaTexts = { currentRequired: string; mismatch: string }

function createSchemaNormal(texts: SchemaTexts) {
  return z
    .object({
      currentPassword: z.string().min(1, texts.currentRequired),
      newPassword: z.string().min(PASSWORD_MIN_LENGTH),
      newPasswordConfirm: z.string(),
    })
    .refine((d) => d.newPassword === d.newPasswordConfirm, {
      message: texts.mismatch,
      path: ['newPasswordConfirm'],
    })
}

function createSchemaMustChange(texts: SchemaTexts) {
  return z
    .object({
      newPassword: z.string().min(PASSWORD_MIN_LENGTH),
      newPasswordConfirm: z.string(),
    })
    .refine((d) => d.newPassword === d.newPasswordConfirm, {
      message: texts.mismatch,
      path: ['newPasswordConfirm'],
    })
}

type FormNormal = z.infer<ReturnType<typeof createSchemaNormal>>
type FormMustChange = z.infer<ReturnType<typeof createSchemaMustChange>>

export default function PasswortAendernPage() {
  const { user, loading, refetch } = useAuth()
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const t = useTranslations('passwort')
  const tc = useTranslations('common')
  const schemaTexts = useMemo(
    () => ({ currentRequired: t('currentRequired'), mismatch: t('mismatch') }),
    [t]
  )
  const schemaNormal = useMemo(() => createSchemaNormal(schemaTexts), [schemaTexts])
  const schemaMustChange = useMemo(() => createSchemaMustChange(schemaTexts), [schemaTexts])

  const mustChange = user?.must_change_password === true

  const formNormal = useForm<FormNormal>({
    resolver: zodResolver(schemaNormal),
    defaultValues: { currentPassword: '', newPassword: '', newPasswordConfirm: '' },
  })
  const formMustChange = useForm<FormMustChange>({
    resolver: zodResolver(schemaMustChange),
    defaultValues: { newPassword: '', newPasswordConfirm: '' },
  })

  useEffect(() => {
    if (!loading && !user) router.replace('/login')
  }, [loading, user, router])

  const onSubmitNormal = async (data: FormNormal) => {
    setError(null)
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: data.currentPassword,
        newPassword: data.newPassword,
      }),
    })
    const json = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !json.success) {
      setError(apiFehlertext(json) ?? t('changeFailed'))
      return
    }
    await refetch()
    router.push('/einstellungen/konto')
    router.refresh()
  }

  const onSubmitMustChange = async (data: FormMustChange) => {
    setError(null)
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword: data.newPassword }),
    })
    const json = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !json.success) {
      setError(apiFehlertext(json) ?? t('changeFailed'))
      return
    }
    await refetch()
    router.push('/einstellungen')
    router.refresh()
  }

  return (
    <ConfigPageLayout requireConfig={false}>
      <main className="max-w-md">
        <Card className="border-subtle">
          <CardHeader>
            <CardTitle className="text-base">
              {mustChange ? t('setNew') : t('change')}
            </CardTitle>
            {mustChange && (
              <p className="text-sm text-muted-foreground">
                {t('resetHint')}
              </p>
            )}
          </CardHeader>
          <CardContent>
            {mustChange ? (
              <form
                method="post"
                onSubmit={formMustChange.handleSubmit(onSubmitMustChange)}
                className="space-y-4"
              >
                {error && (
                  <div className="rounded-lg border border-destructive/30 bg-destructive-well px-4 py-3 text-sm text-destructive">
                    {error}
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="newPassword">{t('new')}</Label>
                  <Input
                    id="newPassword"
                    type="password"
                    autoComplete="new-password"
                    {...formMustChange.register('newPassword')}
                  />
                  {formMustChange.formState.errors.newPassword && (
                    <p className="text-sm text-destructive">
                      {formMustChange.formState.errors.newPassword.message}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newPasswordConfirm">{t('confirm')}</Label>
                  <Input
                    id="newPasswordConfirm"
                    type="password"
                    autoComplete="new-password"
                    {...formMustChange.register('newPasswordConfirm')}
                  />
                  {formMustChange.formState.errors.newPasswordConfirm && (
                    <p className="text-sm text-destructive">
                      {formMustChange.formState.errors.newPasswordConfirm.message}
                    </p>
                  )}
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  disabled={formMustChange.formState.isSubmitting}
                >
                  {formMustChange.formState.isSubmitting ? tc('savingProgress') : t('save')}
                </Button>
              </form>
            ) : (
              <form method="post" onSubmit={formNormal.handleSubmit(onSubmitNormal)} className="space-y-4">
                {error && (
                  <div className="rounded-lg border border-destructive/30 bg-destructive-well px-4 py-3 text-sm text-destructive">
                    {error}
                  </div>
                )}
                <div className="space-y-2">
                  <Label htmlFor="currentPassword">{t('current')}</Label>
                  <Input
                    id="currentPassword"
                    type="password"
                    autoComplete="current-password"
                    {...formNormal.register('currentPassword')}
                  />
                  {formNormal.formState.errors.currentPassword && (
                    <p className="text-sm text-destructive">
                      {formNormal.formState.errors.currentPassword.message}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newPassword">{t('new')}</Label>
                  <Input
                    id="newPassword"
                    type="password"
                    autoComplete="new-password"
                    {...formNormal.register('newPassword')}
                  />
                  {formNormal.formState.errors.newPassword && (
                    <p className="text-sm text-destructive">
                      {formNormal.formState.errors.newPassword.message}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newPasswordConfirm">{t('confirm')}</Label>
                  <Input
                    id="newPasswordConfirm"
                    type="password"
                    autoComplete="new-password"
                    {...formNormal.register('newPasswordConfirm')}
                  />
                  {formNormal.formState.errors.newPasswordConfirm && (
                    <p className="text-sm text-destructive">
                      {formNormal.formState.errors.newPasswordConfirm.message}
                    </p>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button type="submit" disabled={formNormal.formState.isSubmitting}>
                    {formNormal.formState.isSubmitting ? tc('savingProgress') : t('change')}
                  </Button>
                  <Button variant="outline" asChild>
                    <Link href="/einstellungen/konto">{tc('cancel')}</Link>
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </main>
    </ConfigPageLayout>
  )
}
