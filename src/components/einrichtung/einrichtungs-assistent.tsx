'use client'

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import dynamic from 'next/dynamic'
import { useRouter, useSearchParams } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ArrowRight, ChevronLeft } from 'lucide-react'
import { useAuth } from '@/components/auth-provider'
import { Button } from '@/components/ui/button'
import { useNetworkStatus } from '@/hooks/use-network-status'
import { ApiQueryError, fetchApiData } from '@/lib/api-query'
import type { EquipmentItem } from '@/lib/db/types'
import {
  LETZTER_PFLICHTSCHRITT,
  ROLLEN_JE_REISEART,
  SCHAETZGEWICHTE,
  type EinrichtungDaten,
  type Fahrzeugrolle,
} from '@/lib/einrichtung'
import { merkeEinrichtungSpaeter } from '@/lib/einrichtung-spaeter'
import {
  DETAILGRADE,
  STARTER_KATALOG,
  waehleStarterAusruestung,
  type Detailgrad,
  type Reiseart,
} from '@/lib/katalog/starter-katalog'
import { queryKeys } from '@/lib/query-keys'
import { cn } from '@/lib/utils'
import { ExtrasAblauf, zeigeExtra } from './extras'
import { KNOPF, KNOPF_LEISE, Laden, Rahmen, Schritt } from './rahmen'
import {
  AusruestungSchritt,
  FahrzeugeSchritt,
  PersonenSchritt,
  ReiseartSchritt,
  Startklar,
  Willkommen,
  zuladung,
} from './schritte'
import type { SzeneStand } from './stellplatz-szene'

const EquipmentImportWizard = dynamic(
  () => import('@/components/equipment/import/equipment-import-wizard').then((m) => m.EquipmentImportWizard),
  { ssr: false }
)

const FERTIG = LETZTER_PFLICHTSCHRITT + 1
const TEXTE = ['willkommen', 'reiseart', 'personen', 'fahrzeuge', 'ausruestung', 'fertig'] as const

const sende = <T,>(body: object) =>
  fetchApiData<T>('/api/onboarding', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

/**
 * Einrichtungsassistent (Konzept: docs/konzept-onboarding.md). Jeder Schritt wird beim Weitergehen
 * gespeichert; wer abbricht, macht beim nächsten Mal an derselben Stelle weiter.
 */
export function EinrichtungsAssistent() {
  const t = useTranslations('einrichtung')
  const { user, loading, canAccessConfig } = useAuth()
  const router = useRouter()
  const extra = useSearchParams().get('extra')
  // Bleibt nach dem Abschluss stehen, obwohl `onboarding_offen` dann falsch ist
  const [fertig, setFertig] = useState(false)
  const offen = !!user?.onboarding_offen
  /** Extras kommen erst nach den Pflichtschritten, auch einzeln von „Heute“ aus */
  const inExtras = !!extra && canAccessConfig && (!offen || fertig)
  const query = useQuery({
    queryKey: queryKeys.einrichtung.stand,
    queryFn: () => fetchApiData<EinrichtungDaten>('/api/onboarding', { cache: 'no-store' }),
    enabled: offen,
  })

  useEffect(() => {
    if (!loading && !offen && !fertig && !inExtras) router.replace('/')
  }, [loading, offen, fertig, inExtras, router])

  if (inExtras) return <ExtrasAblauf extra={extra} />
  if (query.data && (offen || fertig)) {
    return (
      <Assistent
        start={query.data}
        onFertig={() => setFertig(true)}
        // Ersetzen: „Zurück“ im Browser soll nicht in den abgeschlossenen Assistenten führen
        onExtras={() => zeigeExtra('weiter', true)}
      />
    )
  }
  if (query.isError) {
    return (
      <Rahmen szene={{ tageszeit: 'morgen', reiseart: null, personen: 0, auto: false, lager: false }}>
        <div role="alert" className="mx-auto max-w-[620px] space-y-4 px-4 py-8 lg:py-24">
          <p>{t('ladefehler')}</p>
          <Button className="h-12 rounded-xl px-6 text-base" onClick={() => void query.refetch()}>
            {t('nochmal')}
          </Button>
        </div>
      </Rahmen>
    )
  }
  return <Laden />
}

const text = (kg: number) => String(Math.round(kg))

function Assistent({
  start,
  onFertig,
  onExtras,
}: {
  start: EinrichtungDaten
  onFertig: () => void
  onExtras: () => void
}) {
  const t = useTranslations('einrichtung')
  const { user, refetch } = useAuth()
  const { online } = useNetworkStatus()
  const router = useRouter()
  const queryClient = useQueryClient()

  const [daten, setDaten] = useState(start)
  const [schritt, setSchritt] = useState(Math.min(start.schritt, LETZTER_PFLICHTSCHRITT))
  const [reiseart, setReiseart] = useState<Reiseart>(start.reiseart ?? 'wohnwagen')
  const [haushaltName, setHaushaltName] = useState(start.haushaltName)
  const [personen, setPersonen] = useState(start.personen)
  const [gewichte, setGewichte] = useState<Partial<Record<Fahrzeugrolle, { gesamt: string; leer: string }>>>(() =>
    Object.fromEntries(
      Object.entries(start.fahrzeuge).map(([rolle, f]) => [
        rolle,
        { gesamt: text(f.zulGesamtgewicht), leer: text(f.eigengewicht) },
      ])
    )
  )
  const [geschaetzt, setGeschaetzt] = useState(start.gewichteGeschaetzt)
  const [grad, setGrad] = useState<Detailgrad>('mittel')
  const [abgewaehlt, setAbgewaehlt] = useState<ReadonlySet<string>>(new Set())
  const [immerDabei, setImmerDabei] = useState(true)
  /** `undefined`: noch nicht geändert, dann gilt der Vorschlag */
  const [packortWahl, setPackortWahl] = useState<string | null | undefined>(undefined)
  const [excelOffen, setExcelOffen] = useState(false)
  const importiert = useRef(false)
  const [angelegt, setAngelegt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [fehler, setFehler] = useState<string | null>(null)

  const fahrzeuge = ROLLEN_JE_REISEART[reiseart].map((rolle) => ({
    rolle,
    name: daten.fahrzeuge[rolle]?.name ?? t(`fahrzeuge.rolle.${rolle}`),
    ...(gewichte[rolle] ?? { gesamt: '', leer: '' }),
  }))
  const packorte = ROLLEN_JE_REISEART[reiseart].flatMap((rolle) => daten.fahrzeuge[rolle] ?? [])
  const packort =
    packortWahl === null || packorte.some((p) => p.id === packortWahl)
      ? (packortWahl ?? null)
      : (packorte[packorte.length - 1]?.id ?? null)

  const jeGrad = useMemo(
    () =>
      Object.fromEntries(DETAILGRADE.map((g) => [g, waehleStarterAusruestung(reiseart, g)])) as Record<
        Detailgrad,
        ReturnType<typeof waehleStarterAusruestung>
      >,
    [reiseart]
  )
  const bereiche = STARTER_KATALOG.hauptkategorien
    .map((h) => ({ id: h.id, titel: h.titel, anzahl: jeGrad[grad].filter((a) => a.hauptkategorie.id === h.id).length }))
    .filter((b) => b.anzahl > 0)
  const gewaehlteBereiche = bereiche.filter((b) => !abgewaehlt.has(b.id)).map((b) => b.id)

  const vollstaendig = [
    true,
    true,
    !!haushaltName.trim() && personen.length > 0 && personen.every((p) => p.name.trim()),
    fahrzeuge.every((f) => zuladung(f) !== null),
    gewaehlteBereiche.length > 0,
  ][schritt]

  /** Führt eine Aktion mit Sperre und Fehleranzeige aus */
  const ausfuehren = async (aktion: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setFehler(null)
    try {
      await aktion()
    } catch (e) {
      setFehler(e instanceof ApiQueryError ? e.message : t('fehler'))
      // Vielleicht hat jemand anderes im Team die Einrichtung schon abgeschlossen
      if (e instanceof ApiQueryError && e.status === 409) await refetch()
    } finally {
      setBusy(false)
    }
  }

  const speichere = async (body: object) => {
    const neu = await sende<EinrichtungDaten>(body)
    setDaten(neu)
    queryClient.setQueryData(queryKeys.einrichtung.stand, neu)
    return neu
  }

  const abschliessen = async (anzahl: number) => {
    onFertig()
    setAngelegt(anzahl)
    setSchritt(FERTIG)
    // Stammdaten kommen beim nächsten Öffnen frisch vom Server
    await Promise.all([queryClient.invalidateQueries(), refetch()])
  }

  const importiere = (nurKategorien: boolean) =>
    ausfuehren(async () => {
      const r = await sende<{ angelegt: number }>({
        aktion: 'importieren',
        reiseart,
        detailgrad: grad,
        bereiche: gewaehlteBereiche,
        nurKategorien,
        immerDabei,
        transportId: packort,
      })
      await abschliessen(r.angelegt)
    })

  const excelGeschlossen = () => {
    setExcelOffen(false)
    if (!importiert.current) return
    importiert.current = false
    void ausfuehren(async () => {
      // Der Import lässt sich im Dialog zurücknehmen – dann geht es in diesem Schritt weiter
      const anzahl = (await fetchApiData<EquipmentItem[]>('/api/equipment-items', { cache: 'no-store' })).length
      if (anzahl === 0) return
      await sende({ aktion: 'ueberspringen' })
      await abschliessen(anzahl)
    })
  }

  const weiter = (e: FormEvent) => {
    e.preventDefault()
    // Der Excel-Dialog liegt im React-Baum dieses Formulars, sein Absenden kommt hier mit an
    if (e.target !== e.currentTarget || !vollstaendig || !online) return
    if (schritt === 0) return setSchritt(1)
    if (schritt === 4) return void importiere(false)
    void ausfuehren(async () => {
      if (schritt === 1) await speichere({ aktion: 'reiseart', reiseart })
      if (schritt === 2) {
        const bleibt = new Set(personen.map((p) => p.id))
        const neu = await speichere({
          aktion: 'personen',
          haushaltName,
          personen: personen.map(({ id, name, kind }) => ({ id, name, kind })),
          entfernt: daten.personen.filter((p) => !bleibt.has(p.id)).map((p) => p.id),
        })
        setPersonen(neu.personen)
      }
      if (schritt === 3) {
        await speichere({
          aktion: 'fahrzeuge',
          fahrzeuge: fahrzeuge.map((f) => ({
            rolle: f.rolle,
            name: f.name,
            zulGesamtgewicht: Number(f.gesamt),
            eigengewicht: Number(f.leer),
          })),
          geschaetzt,
        })
      }
      setSchritt(schritt + 1)
    })
  }

  const spaeter = () => {
    merkeEinrichtungSpaeter(user?.mandant?.id)
    router.push('/')
  }

  const abschnitt = TEXTE[schritt] ?? 'willkommen'
  const imSchritt = schritt >= 1 && schritt <= LETZTER_PFLICHTSCHRITT
  const szene: SzeneStand = {
    tageszeit: schritt < 2 ? 'morgen' : schritt < FERTIG ? 'tag' : 'gold',
    reiseart: schritt > 0 ? reiseart : null,
    personen: schritt > 1 ? personen.length : 0,
    auto: schritt > 2 && reiseart !== 'wohnmobil',
    lager: schritt > 3,
  }

  return (
    <Rahmen szene={szene} beenden={schritt < FERTIG ? { text: t('spaeterKurz'), onClick: spaeter } : undefined}>
      <Schritt
        schluessel={schritt}
        onSubmit={weiter}
        marke={
          imSchritt
            ? t('fortschritt', { schritt, gesamt: LETZTER_PFLICHTSCHRITT })
            : schritt === 0
              ? t('fortschrittStart')
              : t('fortschrittFertig')
        }
        pflicht={schritt}
        beenden={schritt < FERTIG ? { text: t('spaeter'), onClick: spaeter } : undefined}
        frage={t(`${abschnitt}.frage`)}
        einleitung={t(`${abschnitt}.einleitung`)}
        meldung={fehler ?? (!online && schritt < FERTIG ? t('offline') : null)}
        fuss={
          schritt === FERTIG ? (
            <div className="flex flex-col gap-2">
              <Button type="button" className={KNOPF} onClick={onExtras}>
                {t('fertig.extras')}
                <ArrowRight aria-hidden className="ml-2 h-5 w-5" />
              </Button>
              <Button type="button" variant="ghost" className={KNOPF_LEISE} onClick={() => router.push('/')}>
                {t('fertig.app')}
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              {schritt > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  aria-label={t('zurueck')}
                  disabled={busy}
                  className="h-[52px] w-[52px] rounded-xl p-0"
                  onClick={() => {
                    setFehler(null)
                    setSchritt(schritt - 1)
                  }}
                >
                  <ChevronLeft aria-hidden className="h-6 w-6" />
                </Button>
              )}
              <Button
                type="submit"
                disabled={!vollstaendig || busy || !online}
                className={cn('h-[52px] min-w-36 rounded-xl px-7 text-base font-semibold', schritt === 0 && 'w-full')}
              >
                {busy ? t('speichert') : schritt === 0 ? t('los') : schritt === 4 ? t('uebernehmen') : t('weiter')}
              </Button>
            </div>
          )
        }
      >
        {schritt === 0 && <Willkommen />}
        {schritt === 1 && <ReiseartSchritt wert={reiseart} onChange={setReiseart} />}
        {schritt === 2 && (
          <PersonenSchritt
            haushaltName={haushaltName}
            onHaushaltName={setHaushaltName}
            personen={personen}
            onPersonen={setPersonen}
            eigeneId={user?.mitreisender_id ?? null}
          />
        )}
        {schritt === 3 && (
          <FahrzeugeSchritt
            fahrzeuge={fahrzeuge}
            geschaetzt={geschaetzt}
            onChange={(rolle, teil) => {
              setGewichte((g) => ({ ...g, [rolle]: { ...(g[rolle] ?? { gesamt: '', leer: '' }), ...teil } }))
              setGeschaetzt(false)
            }}
            onSchaetzen={() => {
              setGewichte((g) => ({
                ...g,
                ...Object.fromEntries(
                  ROLLEN_JE_REISEART[reiseart].map((r) => [
                    r,
                    { gesamt: text(SCHAETZGEWICHTE[r].zulGesamtgewicht), leer: text(SCHAETZGEWICHTE[r].eigengewicht) },
                  ])
                ),
              }))
              setGeschaetzt(true)
            }}
          />
        )}
        {schritt === 4 && (
          <AusruestungSchritt
            grad={grad}
            onGrad={setGrad}
            anzahlJeGrad={{ grob: jeGrad.grob.length, mittel: jeGrad.mittel.length, fein: jeGrad.fein.length }}
            bereiche={bereiche}
            abgewaehlt={abgewaehlt}
            onBereich={(id) =>
              setAbgewaehlt((alt) => {
                const neu = new Set(alt)
                if (!neu.delete(id)) neu.add(id)
                return neu
              })
            }
            immerDabei={immerDabei}
            onImmerDabei={setImmerDabei}
            packorte={packorte}
            packort={packort}
            onPackort={setPackortWahl}
            busy={busy || !online}
            onExcel={() => setExcelOffen(true)}
            onNurKategorien={() => void importiere(true)}
          />
        )}
        {schritt === FERTIG && (
          <Startklar
            personen={daten.personen}
            fahrzeuge={packorte.map((f) => f.name)}
            gegenstaende={angelegt}
            geschaetzt={daten.gewichteGeschaetzt}
          />
        )}
      </Schritt>
      {excelOffen && (
        <EquipmentImportWizard
          open
          onOpenChange={(o) => {
            if (!o) excelGeschlossen()
          }}
          onImported={() => {
            importiert.current = true
          }}
        />
      )}
    </Rahmen>
  )
}
