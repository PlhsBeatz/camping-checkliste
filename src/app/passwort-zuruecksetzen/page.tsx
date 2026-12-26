'use client'

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { AppLogo } from '@/components/app-logo'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { apiFehlertext } from '@/lib/api-fehlertext'
import { isPasswordLongEnough, PASSWORD_MIN_LENGTH } from '@/lib/password-policy'

type Stand = 'pruefen' | 'pruefenFehlgeschlagen' | 'bereit' | 'ungueltig' | 'erfolg'

const senden = (pfad: string, body: unknown) =>
  fetch(`/api/auth/passwort-link/${pfad}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

/**
 * Neues Passwort über den Link aus der E-Mail bzw. vom Betreiber (#535). Das Token steht im
 * Fragment der Adresse und geht nur im Body an die API – so landet es in keinem Request-Log.
 */
export default function PasswortZuruecksetzenPage() {
  const t = useTranslations('allgemein.passwortZuruecksetzen')
  const ta = useTranslations('allgemein.auth')
  const tc = useTranslations('common')
  const [stand, setStand] = useState<Stand>('pruefen')
  const [token, setToken] = useState('')
  const [passwort, setPasswort] = useState('')
  const [wiederholung, setWiederholung] = useState('')
  const [fehler, setFehler] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const pruefen = useCallback(async () => {
    const neu = window.location.hash.slice(1)
    setToken(neu)
    setFehler(null)
    if (!neu) {
      setStand('ungueltig')
      return
    }
    setStand('pruefen')
    try {
      const res = await senden('pruefen', { token: neu })
      const json = (await res.json()) as { data?: { gueltig?: boolean } }
      // 400: verstümmelter Link; alles andere ohne Ergebnis ist ein technischer Fehler
      if (!res.ok && res.status !== 400) setStand('pruefenFehlgeschlagen')
      else setStand(json.data?.gueltig ? 'bereit' : 'ungueltig')
    } catch {
      setStand('pruefenFehlgeschlagen')
    }
  }, [])

  useEffect(() => {
    void pruefen()
    // Neuer Link im selben Tab ändert nur das Fragment, die Seite lädt dabei nicht neu
    const beiWechsel = () => void pruefen()
    window.addEventListener('hashchange', beiWechsel)
    return () => window.removeEventListener('hashchange', beiWechsel)
  }, [pruefen])

  const speichern = async (e: FormEvent) => {
    e.preventDefault()
    if (!isPasswordLongEnough(passwort)) {
      setFehler(t('mindestlaenge', { anzahl: PASSWORD_MIN_LENGTH }))
      return
    }
    if (passwort !== wiederholung) {
      setFehler(t('nichtGleich'))
      return
    }
    setBusy(true)
    setFehler(null)
    try {
      const res = await senden('einloesen', { token, password: passwort })
      if (res.ok) setStand('erfolg')
      else if (res.status === 404) setStand('ungueltig')
      else setFehler(apiFehlertext(await res.json()) ?? t('fehlgeschlagen'))
    } catch {
      setFehler(t('fehlgeschlagen'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-scroll-pattern p-4">
      <div className="w-full max-w-sm space-y-8">
        <div className="flex flex-col items-center gap-3">
          <AppLogo size="default" variant="centered" />
          <h2 className="text-xl font-semibold text-brand-heading">{t('title')}</h2>
        </div>

        {stand === 'pruefen' && (
          <p role="status" className="text-center text-sm text-muted-foreground">
            {t('pruefen')}
          </p>
        )}

        {stand === 'pruefenFehlgeschlagen' && (
          <div className="space-y-4">
            <p role="alert" className="text-center text-sm text-destructive">
              {t('pruefenFehlgeschlagen')}
            </p>
            <Button type="button" className="w-full" onClick={() => void pruefen()}>
              {tc('retry')}
            </Button>
          </div>
        )}

        {stand === 'ungueltig' && (
          <div className="space-y-4">
            <p role="alert" className="text-center text-sm">
              {t('ungueltig')}
            </p>
            <Button asChild className="w-full">
              <Link href="/passwort-vergessen">{t('neuerLink')}</Link>
            </Button>
          </div>
        )}

        {stand === 'erfolg' && (
          <div className="space-y-4">
            <p role="status" className="text-center text-sm">
              {t('erfolg')}
            </p>
            {/* Voll laden: Eine bestehende Anmeldung in diesem Browser ist jetzt ungültig */}
            <Button asChild className="w-full">
              <a href="/login">{ta('toLogin')}</a>
            </Button>
          </div>
        )}

        {stand === 'bereit' && (
          // method="post": Ein Absenden vor der Hydration darf das Passwort nicht in die URL schreiben
          <form method="post" onSubmit={(e) => void speichern(e)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password">{t('neuesPasswort')}</Label>
              <Input
                id="password"
                type="password"
                autoComplete="new-password"
                value={passwort}
                maxLength={200}
                onChange={(e) => setPasswort(e.target.value)}
                aria-describedby="passwort-regel"
              />
              <p id="passwort-regel" className="text-xs text-muted-foreground">
                {t('mindestlaenge', { anzahl: PASSWORD_MIN_LENGTH })}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="passwordConfirm">{ta('passwordConfirm')}</Label>
              <Input
                id="passwordConfirm"
                type="password"
                autoComplete="new-password"
                value={wiederholung}
                maxLength={200}
                onChange={(e) => setWiederholung(e.target.value)}
              />
            </div>
            {fehler && (
              <p role="alert" className="text-sm text-destructive">
                {fehler}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? tc('saving') : t('speichern')}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
