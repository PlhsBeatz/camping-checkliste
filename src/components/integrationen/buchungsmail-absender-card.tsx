'use client'

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import { parseAbsenderListe } from '@/lib/booking-email-absender'
import { queryKeys } from '@/lib/query-keys'

type Daten = { absender: string[] }
const URL = '/api/integrations/booking-mail-absender'

/** Erlaubte Absender des Buchungsmail-Imports (#353) */
export function BuchungsmailAbsenderCard() {
  const t = useTranslations('buchungsmailAbsender')
  const queryClient = useQueryClient()
  const { data, isPending, isError } = useQuery({
    queryKey: queryKeys.integrationen.buchungsmailAbsender,
    queryFn: () => fetchApiData<Daten>(URL),
  })
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [meldung, setMeldung] = useState<{ art: 'ok' | 'fehler'; text: string } | null>(null)

  useEffect(() => {
    if (data) setText(data.absender.join('\n'))
  }, [data])

  const geaendert = !!data && text.trim() !== data.absender.join('\n')

  const speichern = async () => {
    const { eintraege, ungueltig } = parseAbsenderListe(text)
    if (ungueltig.length > 0) {
      setMeldung({ art: 'fehler', text: t('invalid', { werte: ungueltig.join(', ') }) })
      return
    }
    setBusy(true)
    setMeldung(null)
    try {
      const neu = await fetchApiData<Daten>(URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ absender: eintraege }),
      })
      queryClient.setQueryData(queryKeys.integrationen.buchungsmailAbsender, neu)
      setText(neu.absender.join('\n'))
      setMeldung({ art: 'ok', text: t('saved') })
    } catch (e) {
      setMeldung({ art: 'fehler', text: e instanceof ApiQueryError ? e.message : t('saveFailed') })
    } finally {
      setBusy(false)
    }
  }

  const leer = !!data && data.absender.length === 0

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="h-5 w-5" />
          {t('title')}
        </CardTitle>
        <CardDescription className="mt-1.5">{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {isError ? (
          <p className="text-sm text-destructive">{t('loadFailed')}</p>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="buchungsmail-absender">{t('label')}</Label>
              <Textarea
                id="buchungsmail-absender"
                rows={4}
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
            {leer && <p className="text-sm text-accent-orange">{t('emptyWarning')}</p>}
            {meldung && (
              <p
                className={meldung.art === 'ok' ? 'text-sm text-muted-foreground' : 'text-sm text-destructive'}
                role={meldung.art === 'fehler' ? 'alert' : 'status'}
              >
                {meldung.text}
              </p>
            )}
            <Button size="sm" onClick={() => void speichern()} disabled={isPending || busy || !geaendert}>
              {busy ? t('saving') : t('save')}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  )
}
