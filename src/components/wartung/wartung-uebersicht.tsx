'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { CircleCheckBig } from 'lucide-react'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { EMPTY_ILLUSTRATION_CLASS, MaintenanceEmptyIllustration } from '@/components/brand-empty-illustrations'
import { EinklappZeile } from '@/components/einklapp-zeile'
import { Button } from '@/components/ui/button'
import { useEinklappListe } from '@/hooks/use-einklapp-liste'
import type { TransportVehicle, Vacation } from '@/lib/db/types'
import type { Faelligkeit, ZuletztErledigt } from '@/lib/db/wartung'
import { fehlendeVorschlaege, type VorschlagKey } from '@/lib/wartung-vorschlaege'
import { tagMonatJahr } from './termin-format'
import { AbschnittTitel, BaldKarte, ZeitZeile } from './termin-liste'
import { VorschlaegeKarte } from './vorschlaege-karte'

/** `alles`, `ausruestung`, `sonstiges` oder die ID eines Fahrzeugs */
export type WartungFilter = string

function passtZumFilter(termin: Faelligkeit, filter: WartungFilter): boolean {
  if (filter === 'alles') return true
  if (filter === 'ausruestung') return termin.equipment_id != null
  if (filter === 'sonstiges') return termin.equipment_id == null && termin.transport_id == null
  return termin.transport_id === filter
}

type Zeile = { bereich: 'bald' | 'zeit'; termin: Faelligkeit }
const zeilenKey = (z: Zeile) => `${z.bereich}|${z.termin.id}`

/** Was steht an? Fälliges als Karten, der Rest als kompakte Liste, daneben Vorschläge und Erledigtes */
export function WartungUebersichtAnsicht({
  termine,
  zuletzt,
  ausgeblendet,
  filter,
  onFilter,
  alleFahrzeuge,
  fahrzeuge,
  urlaube,
  heute,
  darfAendern,
  terminHref,
  onOeffnen,
  onErledigt,
  onSpaeter,
  onAnlegen,
  onAusgeblendet,
}: {
  termine: Faelligkeit[]
  zuletzt: ZuletztErledigt[]
  ausgeblendet: readonly string[]
  filter: WartungFilter
  onFilter: (filter: WartungFilter) => void
  alleFahrzeuge: readonly TransportVehicle[]
  /** Fahrzeuge in Gebrauch, für die es Vorschläge gibt */
  fahrzeuge: readonly TransportVehicle[]
  urlaube: readonly Vacation[]
  heute: string
  darfAendern: boolean
  terminHref: (id: string) => string
  onOeffnen: (id: string) => void
  onErledigt: (termin: Faelligkeit) => void
  onSpaeter: (termin: Faelligkeit) => void
  onAnlegen: (fahrzeug: TransportVehicle, key: VorschlagKey) => void
  onAusgeblendet: (schluessel: string[]) => void
}) {
  const t = useTranslations('wartung')

  const zeilen = useMemo<Zeile[]>(() => {
    // Ohne Datum ans Ende
    const nachDatum = (a: Faelligkeit, b: Faelligkeit) =>
      (a.naechste_faelligkeit ?? '9999').localeCompare(b.naechste_faelligkeit ?? '9999')
    const istBald = (f: Faelligkeit) => f.ampel_status === 'ueberfaellig' || f.ampel_status === 'bald_faellig'
    const passend = termine.filter((f) => passtZumFilter(f, filter)).sort(nachDatum)
    return [
      ...passend.filter(istBald).map((termin) => ({ bereich: 'bald' as const, termin })),
      ...passend.filter((f) => !istBald(f)).map((termin) => ({ bereich: 'zeit' as const, termin })),
    ]
  }, [termine, filter])
  const eintraege = useEinklappListe(zeilen, zeilenKey, filter)
  const bald = eintraege.filter((e) => e.item.bereich === 'bald')
  const zeit = eintraege.filter((e) => e.item.bereich === 'zeit')
  const anzahl = (liste: typeof eintraege) => liste.filter((e) => e.bewegung !== 'zu').length

  const vorschlaege = useMemo(
    () =>
      darfAendern
        ? fehlendeVorschlaege(fahrzeuge, termine, ausgeblendet).filter(
            (e) => filter === 'alles' || e.fahrzeug.id === filter
          )
        : [],
    [darfAendern, fahrzeuge, termine, ausgeblendet, filter]
  )

  const chips = [
    { id: 'alles', name: t('filter.alles') },
    ...alleFahrzeuge
      .filter((f) => fahrzeuge.some((x) => x.id === f.id) || f.id === filter || termine.some((x) => x.transport_id === f.id))
      .map((f) => ({ id: f.id, name: f.name })),
    ...(termine.some((f) => f.equipment_id) || filter === 'ausruestung'
      ? [{ id: 'ausruestung', name: t('filter.ausruestung') }]
      : []),
    ...(termine.some((f) => !f.equipment_id && !f.transport_id)
      ? [{ id: 'sonstiges', name: t('filter.sonstiges') }]
      : []),
  ]
  const zeigeZuletzt = filter === 'alles' && zuletzt.length > 0
  const rand = vorschlaege.length > 0 || zeigeZuletzt

  return (
    <div className={rand ? 'grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_320px]' : undefined}>
      <div className="min-w-0 space-y-6">
        {chips.length > 2 && (
          <div role="group" aria-label={t('filter.label')} className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <Button
                key={c.id}
                variant={c.id === filter ? 'default' : 'outline'}
                aria-pressed={c.id === filter}
                className="h-11 max-w-full rounded-full px-4"
                onClick={() => onFilter(c.id)}
              >
                <span className="truncate">{c.name}</span>
              </Button>
            ))}
          </div>
        )}

        {eintraege.length === 0 ? (
          <BrandEmptyState
            className="min-h-[30vh]"
            illustration={<MaintenanceEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />}
            title={t('empty.title')}
            description={t(filter !== 'alles' ? 'empty.filtered' : darfAendern ? 'empty.admin' : 'empty.reader')}
          />
        ) : (
          <>
            <section aria-labelledby="wartung-bald">
              <AbschnittTitel id="wartung-bald" anzahl={anzahl(bald)}>
                {t('liste.bald')}
              </AbschnittTitel>
              {bald.length === 0 && (
                <p className="flex items-center gap-3 rounded-xl border border-subtle bg-card px-4 py-4 shadow-sm">
                  <CircleCheckBig className="h-5 w-5 shrink-0 text-brand-heading" aria-hidden />
                  {t('liste.nichtsBald')}
                </p>
              )}
              {bald.map(({ key, item: { termin }, bewegung }) => (
                <EinklappZeile key={key} bewegung={bewegung}>
                  <div className="pb-3">
                    <BaldKarte
                      termin={termin}
                      href={terminHref(termin.id)}
                      onOeffnen={() => onOeffnen(termin.id)}
                      urlaube={urlaube}
                      heute={heute}
                      darfAendern={darfAendern}
                      onErledigt={() => onErledigt(termin)}
                      onSpaeter={() => onSpaeter(termin)}
                    />
                  </div>
                </EinklappZeile>
              ))}
            </section>

            {zeit.length > 0 && (
              <section aria-labelledby="wartung-zeit">
                <AbschnittTitel id="wartung-zeit" anzahl={anzahl(zeit)}>
                  {t('liste.zeit')}
                </AbschnittTitel>
                <div className="overflow-hidden rounded-xl border border-subtle bg-card shadow-sm">
                  {zeit.map(({ key, item: { termin }, bewegung }, i) => (
                    <EinklappZeile key={key} bewegung={bewegung}>
                      <ZeitZeile
                        termin={termin}
                        href={terminHref(termin.id)}
                        onOeffnen={() => onOeffnen(termin.id)}
                        trenner={i > 0}
                      />
                    </EinklappZeile>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>

      {rand && (
        <div className="min-w-0 space-y-6">
          <VorschlaegeKarte
            gruppen={vorschlaege}
            ausgeblendet={ausgeblendet}
            onAnlegen={onAnlegen}
            onAusgeblendet={onAusgeblendet}
          />
          {zeigeZuletzt && (
            <section aria-labelledby="wartung-zuletzt">
              <AbschnittTitel id="wartung-zuletzt">{t('liste.zuletzt')}</AbschnittTitel>
              <ul className="divide-y divide-border overflow-hidden rounded-xl border border-subtle bg-card shadow-sm">
                {zuletzt.map((z) => (
                  <li key={z.id}>
                    <button
                      type="button"
                      onClick={() => onOeffnen(z.faelligkeit_id)}
                      className="block min-h-14 w-full px-4 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <span className="block break-words font-medium">{z.name}</span>
                      <span className="block text-sm text-muted-foreground">{tagMonatJahr(z.datum)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  )
}
