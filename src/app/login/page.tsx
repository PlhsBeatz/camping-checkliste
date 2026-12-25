'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { Suspense, useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import { useAuth } from '@/components/auth-provider'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { zielNachAnmeldung } from '@/lib/startseite'
import { AppLogo } from '@/components/app-logo'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

const schema = z.object({
  email: z.string().email('Ungültige E-Mail'),
  password: z.string().min(1, 'Passwort erforderlich')
})

type FormData = z.infer<typeof schema>

/** Nur interne Navigation (open-redirect-Schutz); Query-Strings bleiben erhalten. */
function resolveLoginCallback(candidate: string | null): string {
  const fallback = '/'
  if (!candidate) return fallback
  const trimmed = candidate.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback
  return trimmed
}

function LoginForm() {
  const ta = useTranslations('allgemein.auth')
  const td = useTranslations('allgemein.datenschutz')
  const router = useRouter()
  const { refetch } = useAuth()
  const searchParams = useSearchParams()
  const callbackUrl = resolveLoginCallback(searchParams.get('callbackUrl'))
  const [error, setError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<FormData>({
    resolver: zodResolver(schema)
  })

  const onSubmit = async (data: FormData) => {
    setError(null)
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: data.email, password: data.password })
    })
    const json = (await res.json()) as { success?: boolean; error?: string; ziel?: string }
    if (!res.ok || !json.success) {
      setError(apiFehlertext(json) ?? 'Login fehlgeschlagen')
      return
    }
    await refetch()
    // Betreiber ohne Team (#410): nur der Betriebsbereich steht offen
    router.push(json.ziel && !callbackUrl.startsWith(json.ziel) ? json.ziel : zielNachAnmeldung(callbackUrl))
    router.refresh()
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-scroll-pattern p-4">
      <div className="w-full max-w-sm space-y-8">
        <AppLogo size="default" variant="centered" subtitle="Anmelden" />

        {/* method="post": Ein Absenden vor der Hydration darf das Passwort nicht in die URL schreiben */}
        <form method="post" onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {error && (
            <div className="rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
              {error}
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="email">{ta('email')}</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="name@beispiel.de"
              {...register('email')}
            />
            {errors.email && (
              <p className="text-sm text-red-600">{errors.email.message}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">{ta('password')}</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              {...register('password')}
            />
            {errors.password && (
              <p className="text-sm text-red-600">{errors.password.message}</p>
            )}
          </div>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? ta('loggingIn') : ta('login')}
          </Button>
        </form>

        <p className="text-center text-sm text-gray-600">
          <Link
            href="/passwort-vergessen"
            className="text-brand-heading hover:underline"
          >
            {ta('forgotPassword')}
          </Link>
        </p>
        <p className="text-center text-xs text-muted-foreground">
          <Link href="/datenschutz" className="hover:underline">
            {td('link')}
          </Link>
        </p>
      </div>
    </div>
  )
}

function LoginLoadingFallback() {
  const tc = useTranslations('common')
  return (
    <div className="min-h-screen flex items-center justify-center bg-scroll-pattern">
      <p className="text-gray-600">{tc('pageLoading')}</p>
    </div>
  )
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginLoadingFallback />}>
      <LoginForm />
    </Suspense>
  )
}
