'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState, useEffect } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { useTranslations } from 'next-intl'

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

export default function EinladungPage() {
  const params = useParams()
  const token = params.token as string
  const t = useTranslations('einladung')
  const ta = useTranslations('allgemein.auth')
  const td = useTranslations('allgemein.datenschutz')
  const [invitation, setInvitation] = useState<{
    mitreisender_name: string
    team_name: string
    role: string
    angemeldet_als: string | null
    bereits_mitglied: boolean
  } | null>(null)
  const [annehmend, setAnnehmend] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting }
  } = useForm<FormData>({
    resolver: zodResolver(baueSchema(ta('passwoerterUngleich')))
  })

  useEffect(() => {
    if (!token) return
    fetch(`/api/auth/accept-invite?token=${encodeURIComponent(token)}`)
      .then(res => res.json())
      .then((data: unknown) => {
        const d = data as {
          success?: boolean
          mitreisender_name?: string
          team_name?: string
          role?: string
          angemeldet_als?: string | null
          bereits_mitglied?: boolean
          error?: string
        }
        if (d.success && d.mitreisender_name) {
          setInvitation({
            mitreisender_name: d.mitreisender_name,
            team_name: d.team_name ?? '',
            role: d.role ?? '',
            angemeldet_als: d.angemeldet_als ?? null,
            bereits_mitglied: d.bereits_mitglied === true,
          })
        } else {
          setError(apiFehlertext(d) ?? t('ungueltig'))
        }
      })
      .catch(() => setError(t('ladeFehler')))
      .finally(() => setLoading(false))
  }, [token, t])

  const onSubmit = async (data: FormData) => {
    setError(null)
    const res = await fetch('/api/auth/accept-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        email: data.email,
        password: data.password
      })
    })
    const json = (await res.json()) as { success?: boolean; error?: string }
    if (!res.ok || !json.success) {
      setError(apiFehlertext(json) ?? t('registrierenFehler'))
      return
    }
    // Vollständig neu laden: Der Auth-Zustand stammt noch von vor der Anmeldung (kein Nutzer) –
    // ein clientseitiger Wechsel zeigt sonst die App und schickt dann zur Anmeldung
    window.location.assign('/')
  }

  // Angemeldetes Konto tritt dem Team bei (#405); Neuladen öffnet die App im neuen Team
  const mitKontoAnnehmen = async () => {
    setError(null)
    setAnnehmend(true)
    try {
      const res = await fetch('/api/auth/accept-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, bestehendesKonto: true }),
      })
      const json = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !json.success) {
        setError(apiFehlertext(json) ?? t('annehmenFehlgeschlagen'))
        return
      }
      window.location.assign('/')
    } catch {
      setError(t('annehmenFehlgeschlagen'))
    } finally {
      setAnnehmend(false)
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-scroll-pattern">
        <p className="text-gray-600">{t('laedt')}</p>
      </div>
    )
  }

  if (error && !invitation) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-scroll-pattern p-4 gap-4">
        <p className="text-destructive text-center">{error}</p>
        <Button asChild variant="outline">
          <a href="/login">{ta('toLogin')}</a>
        </Button>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-scroll-pattern p-4">
      <div className="w-full max-w-sm space-y-8">
        <div className="flex flex-col items-center gap-3">
          <AppLogo size="default" variant="centered" />
          <div className="text-center">
            <h2 className="text-xl font-semibold text-brand-heading">{t('titel')}</h2>
            {invitation?.team_name && (
              <p className="text-muted-foreground mt-1">{t('teamHinweis', { team: invitation.team_name })}</p>
            )}
            {!invitation?.angemeldet_als && (
              <p className="text-gray-600 mt-1">
                {t.rich('kontoErstellenFuer', {
                  name: invitation?.mitreisender_name ?? '',
                  strong: (chunks) => <strong>{chunks}</strong>,
                })}
              </p>
            )}
          </div>
        </div>

        {invitation?.angemeldet_als ? (
          <div className="space-y-4">
            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive-well px-4 py-3 text-sm text-destructive">
                {error}
              </div>
            )}
            <p className="text-center text-sm">{t('angemeldetAls', { email: invitation.angemeldet_als })}</p>
            {invitation.bereits_mitglied ? (
              <>
                <p className="text-center text-sm text-muted-foreground">{t('bereitsMitglied')}</p>
                <Button asChild variant="outline" className="w-full">
                  <Link href="/">{t('zurApp')}</Link>
                </Button>
              </>
            ) : (
              <Button type="button" className="w-full" disabled={annehmend} onClick={() => void mitKontoAnnehmen()}>
                {annehmend ? t('wirdAngenommen') : t('mitKontoAnnehmen')}
              </Button>
            )}
          </div>
        ) : (
        <>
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
              placeholder="name@beispiel.de"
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
            {isSubmitting ? ta('creating') : t('kontoErstellenSubmit')}
          </Button>
        </form>
        <p className="text-center text-sm text-muted-foreground">
          {t('kontoVorhanden')}{' '}
          <Link
            href={`/login?callbackUrl=${encodeURIComponent(`/einladung/${token}`)}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('anmeldenUndAnnehmen')}
          </Link>
        </p>
        </>
        )}
        <p className="text-center text-xs text-muted-foreground">
          <Link href="/datenschutz" className="hover:underline">
            {td('link')}
          </Link>
        </p>
      </div>
    </div>
  )
}
