'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ArrowRight, ChevronLeft } from 'lucide-react'
import { useAuth } from '@/components/auth-provider'
import { CampingAppIcon } from '@/components/camping-app-icon'
import { SkeletonBereich } from '@/components/list-skeleton'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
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
import {
  AusruestungSchritt,
  FahrzeugeSchritt,
  PersonenSchritt,
  ReiseartSchritt,
  Startklar,
  Willkommen,
  zuladung,
} from './schritte'
import { PALETTEN, StellplatzSzene, type SzeneStand } from './stellplatz-szene'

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

/** Rahmen: links bzw. oben die Szene, rechts bzw. darunter der Schritt */
function Rahmen({ szene, onSpaeter, children }: { szene: SzeneStand; onSpaeter?: () => void; children: ReactNode }) {
  const t = useTranslations('einrichtung')
  const farben = PALETTEN[szene.tageszeit]
  return (
    <main
      className="min-h-dvh bg-background lg:pl-[47%]"
      style={{ '--szene-text': farben.txt, '--szene-himmel': farben.h1 } as CSSProperties}
    >
      <div className="relative h-[216px] overflow-hidden bg-[var(--szene-himmel)] sm:h-[380px] lg:fixed lg:inset-y-0 lg:left-0 lg:h-auto lg:w-[47%]">
        <StellplatzSzene stand={szene} className="absolute inset-x-0 bottom-0 h-[390px] w-full lg:h-full" />
        <div className="relative flex items-center justify-between px-4 py-3 text-[var(--szene-text)] lg:px-11 lg:py-9">
          <span className="flex items-center gap-3">
            <CampingAppIcon className="h-10 w-10 rounded-lg" />
            {/* Markenname – wird nicht übersetzt */}
            <span className="text-xl font-bold tracking-tight">{'CampCheck'}</span>
          </span>
          {onSpaeter && (
            <Button type="button" variant="outline" className="h-11 rounded-full px-4 lg:hidden" onClick={onSpaeter}>
              {t('spaeterKurz')}
            </Button>
          )}
        </div>
      </div>
      <div className="relative -mt-6 rounded-t-3xl bg-background lg:mt-0 lg:rounded-none">{children}</div>
    </main>
  )
}

function Laden() {
  const t = useTranslations('einrichtung')
  return (
    <Rahmen szene={{ tageszeit: 'morgen', reiseart: null, personen: 0, auto: false, lager: false }}>
      <SkeletonBereich label={t('laedt')} className="mx-auto max-w-[620px] space-y-4 px-4 py-6 lg:py-24">
        <Skeleton className="h-8 w-2/3" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </SkeletonBereich>
    </Rahmen>
  )
}

/**
 * Einrichtungsassistent (Konzept: docs/konzept-onboarding.md). Jeder Schritt wird beim Weitergehen
 * gespeichert; wer abbricht, macht beim nächsten Mal an derselben Stelle weiter.
 */
export function EinrichtungsAssistent() {
  const t = useTranslations('einrichtung')
  const { user, loading } = useAuth()
  const router = useRouter()
  // Bleibt nach dem Abschluss stehen, obwohl `onboarding_offen` dann falsch ist
  const [fertig, setFertig] = useState(false)
  const offen = !!user?.onboarding_offen
  const query = useQuery({
    queryKey: queryKeys.einrichtung.stand,
    queryFn: () => fetchApiData<EinrichtungDaten>('/api/onboarding', { cache: 'no-store' }),
    enabled: offen,
  })

  useEffect(() => {
    if (!loading && !offen && !fertig) router.replace('/')
  }, [loading, offen, fertig, router])

  if (query.data && (offen || fertig)) return <Assistent start={query.data} onFertig={() => setFertig(true)} />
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

function Assistent({ start, onFertig }: { start: EinrichtungDaten; onFertig: () => void }) {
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

  // Beim Schrittwechsel nach oben und Fokus auf die Überschrift (Screenreader liest den neuen Schritt vor)
  const ueberschrift = useRef<HTMLHeadingElement>(null)
  const erster = useRef(true)
  useEffect(() => {
    if (erster.current) {
      erster.current = false
      return
    }
    window.scrollTo({ top: 0, behavior: 'instant' })
    ueberschrift.current?.focus({ preventScroll: true })
  }, [schritt])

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
    <Rahmen szene={szene} onSpaeter={schritt < FERTIG ? spaeter : undefined}>
      <form
        onSubmit={weiter}
        noValidate
        className="flex min-h-[calc(100dvh-192px)] flex-col px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3 sm:min-h-0 lg:min-h-dvh lg:px-14 lg:pb-8 lg:pt-7"
      >
        <div className="flex min-h-11 items-center gap-4">
          <span className="shrink-0 text-sm font-semibold">
            {imSchritt
              ? t('fortschritt', { schritt, gesamt: LETZTER_PFLICHTSCHRITT })
              : schritt === 0
                ? t('fortschrittStart')
                : t('fortschrittFertig')}
          </span>
          <span aria-hidden className="flex flex-1 gap-1">
            {[1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={cn(
                  'h-1.5 flex-1 rounded-full',
                  schritt >= i ? 'bg-primary dark:bg-[hsl(var(--brand-green-heading))]' : 'bg-border'
                )}
              />
            ))}
          </span>
          {schritt < FERTIG && (
            <Button
              type="button"
              variant="link"
              className="hidden h-11 px-0 text-brand-heading lg:inline-flex"
              onClick={spaeter}
            >
              {t('spaeter')}
            </Button>
          )}
        </div>

        {/* Ab lg steht die Überschrift links im Himmel der Szene */}
        <div className="space-y-1.5 pb-5 pt-2 lg:fixed lg:left-0 lg:top-28 lg:w-[47%] lg:space-y-3 lg:px-11 lg:text-[var(--szene-text)]">
          <h1
            ref={ueberschrift}
            tabIndex={-1}
            className="text-balance text-3xl font-bold tracking-tight text-brand-heading outline-none lg:text-[2.75rem] lg:leading-[1.08] lg:text-[var(--szene-text)]"
          >
            {t(`${abschnitt}.frage`)}
          </h1>
          <p className="max-w-[430px] text-pretty text-muted-foreground lg:text-lg lg:text-[var(--szene-text)]">
            {t(`${abschnitt}.einleitung`)}
          </p>
        </div>

        <div className="mx-auto flex w-full max-w-[620px] flex-1 flex-col lg:justify-center lg:py-5">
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
        </div>

        <div className="mx-auto w-full max-w-[620px] pt-5">
          {(fehler || (!online && schritt < FERTIG)) && (
            <p role="alert" className="mb-3 rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive-text">
              {fehler ?? t('offline')}
            </p>
          )}
          {schritt === FERTIG ? (
            <div className="flex flex-col gap-2">
              <Button
                type="button"
                className="h-[52px] rounded-xl text-base font-semibold"
                onClick={() => router.push('/urlaube')}
              >
                {t('fertig.urlaub')}
                <ArrowRight aria-hidden className="ml-2 h-5 w-5" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-[52px] rounded-xl text-base font-semibold text-brand-heading hover:bg-muted hover:text-foreground"
                onClick={() => router.push('/')}
              >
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
          )}
        </div>
      </form>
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
