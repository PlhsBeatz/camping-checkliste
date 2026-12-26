'use client'

import { useState, type FormEvent } from 'react'
import { useTranslations } from 'next-intl'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** „Passwort vergessen“: E-Mail-Adresse eingeben, Link anfordern (#535) */
export function PasswortLinkFormular() {
  const t = useTranslations('allgemein.passwortVergessen')
  const ta = useTranslations('allgemein.auth')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [gesendet, setGesendet] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  const anfordern = async (e: FormEvent) => {
    e.preventDefault()
    if (!z.email().safeParse(email.trim()).success) {
      setFehler(t('emailUngueltig'))
      return
    }
    setBusy(true)
    setFehler(null)
    try {
      const res = await fetch('/api/auth/passwort-link/anfordern', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })
      if (res.ok) {
        setGesendet(true)
      } else if (res.status === 429) {
        const sekunden = Number(res.headers.get('Retry-After')) || 60
        setFehler(t('zuVieleAnfragen', { minuten: Math.max(1, Math.ceil(sekunden / 60)) }))
      } else {
        setFehler(t('fehlgeschlagen'))
      }
    } catch {
      setFehler(t('fehlgeschlagen'))
    } finally {
      setBusy(false)
    }
  }

  if (gesendet) {
    return (
      <p role="status" className="rounded-lg border border-subtle bg-card px-4 py-3 text-sm">
        {t('gesendet')}
      </p>
    )
  }

  return (
    <form method="post" noValidate onSubmit={(e) => void anfordern(e)} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="email">{ta('email')}</Label>
        <Input
          id="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={!!fehler}
          aria-describedby={fehler ? 'passwort-link-fehler' : undefined}
        />
      </div>
      {fehler && (
        <p id="passwort-link-fehler" role="alert" className="text-sm text-destructive">
          {fehler}
        </p>
      )}
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? t('wirdGesendet') : t('senden')}
      </Button>
    </form>
  )
}
