'use client'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Copy, Mail, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import { parseAbsenderListe, type VerworfeneBuchungsmails } from '@/lib/booking-email-absender'
import { formatDateTime } from '@/lib/i18n/format'
import { queryKeys } from '@/lib/query-keys'

type Daten = {
  absender: string[]
  konten: string[]
  verworfen: VerworfeneBuchungsmails | null
  /** Import-Adresse des Teams (#409); null ohne konfigurierte Basisadresse */
  adresse: string | null
}
const URL = '/api/integrations/booking-mail-absender'
const ZEILENUMBRUCH = '\n'

/**
 * Absenderregeln des Buchungsmail-Imports (#353): Konto-Adressen sind immer erlaubt,
 * die Liste erlaubt zusätzliche Absender; Zähler zeigt verworfene Mails.
 */
export function BuchungsmailAbsenderCard() {
  const t = useTranslations('buchungsmailAbsender')
  const tc = useTranslations('common')
  const queryClient = useQueryClient()
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.integrationen.buchungsmailAbsender,
    queryFn: () => fetchApiData<Daten>(URL),
  })
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [meldung, setMeldung] = useState<{ art: 'ok' | 'fehler'; text: string } | null>(null)

  useEffect(() => {
    if (data) setText(data.absender.join(ZEILENUMBRUCH))
  }, [data])

  const geaendert = !!data && text.trim() !== data.absender.join(ZEILENUMBRUCH)

  const anwenden = (neu: Daten) => {
    queryClient.setQueryData(queryKeys.integrationen.buchungsmailAbsender, neu)
    setText(neu.absender.join(ZEILENUMBRUCH))
  }

  const fehler = (e: unknown) =>
    setMeldung({ art: 'fehler', text: e instanceof ApiQueryError ? e.message : tc('saveFailed') })

  const speichern = async () => {
    const { eintraege, ungueltig } = parseAbsenderListe(text)
    if (ungueltig.length > 0) {
      setMeldung({ art: 'fehler', text: t('invalid', { werte: ungueltig.join(', ') }) })
      return
    }
    setBusy(true)
    setMeldung(null)
    try {
      anwenden(
        await fetchApiData<Daten>(URL, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ absender: eintraege }),
        })
      )
      setMeldung({ art: 'ok', text: tc('saved') })
    } catch (e) {
      fehler(e)
    } finally {
      setBusy(false)
    }
  }

  const adresseKopieren = async () => {
    if (!data?.adresse) return
    try {
      await navigator.clipboard.writeText(data.adresse)
      setMeldung({ art: 'ok', text: t('adresseKopiert') })
    } catch {
      setMeldung({ art: 'fehler', text: tc('saveFailed') })
    }
  }

  const [frageErneuern, setFrageErneuern] = useState(false)

  const adresseErneuern = async () => {
    setBusy(true)
    setMeldung(null)
    try {
      anwenden(await fetchApiData<Daten>(URL, { method: 'POST' }))
    } catch (e) {
      fehler(e)
    } finally {
      setBusy(false)
    }
  }

  const zaehlerZuruecksetzen = async () => {
    setBusy(true)
    setMeldung(null)
    try {
      anwenden(await fetchApiData<Daten>(URL, { method: 'DELETE' }))
    } catch (e) {
      fehler(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="h-5 w-5" />
          {t('title')}
        </CardTitle>
        <CardDescription className="mt-1.5">{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isError ? (
          <p className="text-sm text-destructive">{t('loadFailed')}</p>
        ) : (
          <>
            <div className="space-y-1.5">
              <p className="text-sm font-medium">{t('adresseLabel')}</p>
              {data?.adresse ? (
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-md border border-subtle bg-muted px-2 py-1 text-sm break-all">
                    {data.adresse}
                  </code>
                  <Button size="sm" variant="outline" onClick={() => void adresseKopieren()} aria-label={t('adresseKopieren')}>
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => setFrageErneuern(true)}>
                    <RefreshCw className="mr-1.5 h-4 w-4" />
                    {t('adresseErneuern')}
                  </Button>
                </div>
              ) : (
                data && <p className="text-sm text-muted-foreground">{t('adresseFehlt')}</p>
              )}
              <p className="text-xs text-muted-foreground">{t('adresseHint')}</p>
            </div>

            <div className="space-y-1.5">
              <p className="text-sm font-medium">{t('kontenLabel')}</p>
              {data && data.konten.length > 0 && (
                <ul className="flex flex-wrap gap-1.5" aria-label={t('kontenLabel')}>
                  {data.konten.map((k) => (
                    <li key={k} className="rounded-full border border-subtle bg-muted px-2.5 py-0.5 text-xs">
                      {k}
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">{t('kontenHint')}</p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="buchungsmail-absender">{t('label')}</Label>
              <Textarea
                id="buchungsmail-absender"
                rows={3}
                value={text}
                disabled={isPending || busy}
                placeholder={t('placeholder')}
                onChange={(e) => {
                  setText(e.target.value)
                  setMeldung(null)
                }}
              />
              <p className="text-xs text-muted-foreground">{t('hint')}</p>
            </div>

            {meldung && (
              <p
                className={meldung.art === 'ok' ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}
                role={meldung.art === 'fehler' ? 'alert' : 'status'}
              >
                {meldung.text}
              </p>
            )}
            <Button size="sm" onClick={() => void speichern()} disabled={isPending || busy || !geaendert}>
              {busy ? tc('savingProgress') : tc('save')}
            </Button>

            {data &&
              (data.verworfen ? (
                <div className="flex flex-wrap items-center gap-2 border-t border-subtle pt-3">
                  <p className="text-sm text-accent-orange">
                    {t('verworfen', {
                      anzahl: data.verworfen.anzahl,
                      datum: formatDateTime(data.verworfen.zuletztAm),
                      domain: data.verworfen.zuletztDomain ?? 'none',
                    })}
                  </p>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => void zaehlerZuruecksetzen()}>
                    {t('verworfenReset')}
                  </Button>
                </div>
              ) : (
                <p className="border-t border-subtle pt-3 text-xs text-muted-foreground">{t('verworfenNone')}</p>
              ))}
          </>
        )}
      </CardContent>
      <ConfirmDialog
        open={frageErneuern}
        onOpenChange={setFrageErneuern}
        title={t('adresseErneuernTitel')}
        description={t('adresseErneuernConfirm')}
        confirmLabel={t('adresseErneuern')}
        onConfirm={() => void adresseErneuern()}
      />
    </Card>
  )
}
