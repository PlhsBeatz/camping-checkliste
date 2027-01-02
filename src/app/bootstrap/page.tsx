'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AppLogo } from '@/components/app-logo'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { PASSWORD_MIN_LENGTH, PASSWORD_MIN_LENGTH_MESSAGE } from '@/lib/password-policy'

const baueSchema = (ungleich: string) => z.object({
  email: z.string().email(),
  password: z.string().min(PASSWORD_MIN_LENGTH, PASSWORD_MIN_LENGTH_MESSAGE),
  passwordConfirm: z.string()
}).refine(data => data.password === data.passwordConfirm, {
  message: ungleich,
  path: ['passwordConfirm']
})

type FormData = z.infer<ReturnType<typeof baueSchema>>

export default function BootstrapPage() {
  const t = useTranslations('allgemein.bootstrap')
  const ta = useTranslations('allgemein.auth')
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<FormData>({
    resolver: zodResolver(baueSchema(ta('passwoerterUngleich')))
  })

  const onSubmit = async (data: FormData) => {
    setError(null)
    const res = await fetch('/api/auth/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: data.email, password: data.password })
    })
    const json = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !json.success) {
      setError(apiFehlertext(json) ?? t('fehler'))
      return
    }
    router.push('/')
    router.refresh()
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-scroll-pattern p-4">
      <div className="w-full max-w-sm space-y-8">
        <div className="flex flex-col items-center gap-3">
          <AppLogo size="default" variant="centered" />
          <div className="text-center">
            <h2 className="text-xl font-semibold text-brand-heading">{t('title')}</h2>
            <p className="text-sm text-gray-600 mt-1">
              {t('description')}
            </p>
          </div>
        </div>

        {/* method="post": Ein Absenden vor der Hydration darf das Passwort nicht in die URL schreiben */}
        <form method="post" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive-well px-4 py-3 text-sm text-destructive">
              {error}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="email">{ta('email')}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="admin@beispiel.de"
              {...register('email')}
            />
            {errors.email && (
              <p className="text-sm text-destructive">{errors.email.message}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">{ta('password')}</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              {...register('password')}
            />
            {errors.password && (
              <p className="text-sm text-destructive">{errors.password.message}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="passwordConfirm">{ta('passwordConfirm')}</Label>
            <Input
              id="passwordConfirm"
              type="password"
              autoComplete="new-password"
              {...register('passwordConfirm')}
            />
            {errors.passwordConfirm && (
              <p className="text-sm text-destructive">{errors.passwordConfirm.message}</p>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? ta('creating') : t('submit')}
          </Button>
        </form>

        <p className="text-center text-sm text-gray-600">
          <a href="/login" className="text-brand-heading hover:underline">
            {ta('toLogin')}
          </a>
        </p>
      </div>
    </div>
  )
}
