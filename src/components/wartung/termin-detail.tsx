'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Bell, CalendarClock, CheckCircle2, Hourglass, Info, Link2, NotebookPen, Repeat } from 'lucide-react'
import type { TransportVehicle, Vacation } from '@/lib/db/types'
import type { Faelligkeit, FaelligkeitVorlage } from '@/lib/db/wartung'
import { vorschlagZuName } from '@/lib/wartung-vorschlaege'
import { gehoertZu, tagMonatJahr, useDauer } from './termin-format'
import { RestTage, TerminHinweise, TerminKnoepfe } from './termin-liste'
import { TerminVerlauf } from './termin-verlauf'

/** Ein Termin im Ganzen: Stand, Eckdaten, Hinweise und Verlauf */
export function TerminDetail({
  termin,
  heute,
  urlaube,
  fahrzeuge,
  vorlagen,
  stand,
  darfAendern,
  onErledigt,
  onSpaeter,
  onGeaendert,
}: {
  termin: Faelligkeit
  heute: string
  urlaube: readonly Vacation[]
  fahrzeuge: readonly TransportVehicle[]
  vorlagen: readonly FaelligkeitVorlage[]
  /** Zählt Änderungen, damit der Verlauf neu lädt */
  stand: number
  darfAendern: boolean
  onErledigt: () => void
  onSpaeter: () => void
  onGeaendert: () => void
}) {
  const t = useTranslations('wartung.detail')
  const tWartung = useTranslations('wartung')
  const tv = useTranslations('wartung.vorschlag')
  const dauer = useDauer()

  const faellig = termin.naechste_faelligkeit?.slice(0, 10) ?? null
  const bald = termin.ampel_status === 'ueberfaellig' || termin.ampel_status === 'bald_faellig'
  const fahrzeug = fahrzeuge.find((f) => f.id === termin.transport_id) ?? null
  const vorschlag = vorschlagZuName(termin.name, fahrzeug)
  const hinweis =
    vorlagen.find((v) => v.name === termin.name)?.hinweis || (vorschlag ? tv(`${vorschlag.key}.hinweis`) : null)
  const abstand =
    termin.intervall_einheit && termin.intervall_wert
      ? { einheit: termin.intervall_einheit, count: termin.intervall_wert }
      : null
  const altert = termin.typ === 'alter_anzeige'
  const name = gehoertZu(termin)

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <section className="space-y-3 rounded-xl border border-subtle bg-card p-4 shadow-sm lg:px-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-xl font-bold text-brand-heading">
              {termin.is_archived
                ? t('fertig')
                : faellig
                  ? t(faellig < heute ? 'war' : 'bis', { datum: tagMonatJahr(faellig) })
                  : t('ohneTermin')}
            </p>
            {bald && !termin.is_archived && <RestTage termin={termin} heute={heute} />}
          </div>
          {!termin.is_archived && (
            <>
              <TerminHinweise termin={termin} urlaube={urlaube} heute={heute} />
              {darfAendern && (
                <TerminKnoepfe
                  termin={termin}
                  urlaube={urlaube}
                  heute={heute}
                  onErledigt={onErledigt}
                  onSpaeter={onSpaeter}
                  className="pt-1"
                />
              )}
            </>
          )}
        </section>

        <dl className="divide-y divide-border rounded-xl border border-subtle bg-card shadow-sm">
          {name && <Angabe icon={<Link2 className="h-5 w-5" />} titel={t('gehoertZu')} wert={name} />}
          {termin.typ === 'festes_datum' ? (
            <Angabe icon={<Repeat className="h-5 w-5" />} titel={t('wieOft')} wert={t('einmal')} />
          ) : (
            abstand &&
            (altert ? (
              <Angabe
                icon={<Hourglass className="h-5 w-5" />}
                titel={t('haltbar')}
                wert={tWartung(`einheit.${abstand.einheit}`, { count: abstand.count })}
              />
            ) : (
              <Angabe icon={<Repeat className="h-5 w-5" />} titel={t('wieOft')} wert={t('alle', abstand)} />
            ))
          )}
          {altert && termin.bezug_datum && (
            <Angabe
              icon={<CalendarClock className="h-5 w-5" />}
              titel={t('gekauft')}
              wert={tagMonatJahr(termin.bezug_datum)}
            />
          )}
          {termin.typ === 'intervall' && termin.letzte_erledigung_am && (
            <Angabe
              icon={<CheckCircle2 className="h-5 w-5" />}
              titel={t('zuletzt')}
              wert={tagMonatJahr(termin.letzte_erledigung_am)}
            />
          )}
          <Angabe
            icon={<Bell className="h-5 w-5" />}
            titel={t('erinnerung')}
            wert={t('erinnerungVorher', { dauer: dauer(termin.warnung_tage_vorher) })}
          />
          {termin.notizen?.trim() && (
            <Angabe icon={<NotebookPen className="h-5 w-5" />} titel={t('notiz')} wert={termin.notizen} />
          )}
        </dl>

        {hinweis && (
          <section className="rounded-xl border border-subtle bg-card p-4 shadow-sm">
            <h2 className="flex items-center gap-2 font-semibold text-brand-heading">
              <Info className="h-5 w-5" aria-hidden />
              {t('gutZuWissen')}
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm">{hinweis}</p>
          </section>
        )}
      </div>
      <TerminVerlauf key={termin.id} termin={termin} stand={stand} canAdmin={darfAendern} onChanged={onGeaendert} />
    </div>
  )
}

function Angabe({ icon, titel, wert }: { icon: ReactNode; titel: string; wert: string }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="shrink-0 text-brand-heading" aria-hidden>
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="text-sm text-muted-foreground">{titel}</dt>
        <dd className="whitespace-pre-line break-words font-medium">{wert}</dd>
      </div>
    </div>
  )
}
