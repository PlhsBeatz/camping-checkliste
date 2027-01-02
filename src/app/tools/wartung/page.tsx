'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, MoreVertical, Pencil, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth-provider'
import { BrandFab } from '@/components/brand-fab'
import { PageHeader } from '@/components/page-header'
import { PageShell } from '@/components/page-shell'
import { SeiteLaedt } from '@/components/seite-laedt'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useBottomToast } from '@/components/undo-toast'
import { ErledigtDialog } from '@/components/wartung/erledigt-dialog'
import { SpaeterDialog } from '@/components/wartung/spaeter-dialog'
import { TerminDetail } from '@/components/wartung/termin-detail'
import { TerminDialog, type TerminDialogStart } from '@/components/wartung/termin-dialog'
import { tagMitWochentag, tagMonatJahr } from '@/components/wartung/termin-format'
import { WartungSkeleton } from '@/components/wartung/wartung-skeleton'
import { WartungUebersichtAnsicht, type WartungFilter } from '@/components/wartung/wartung-uebersicht'
import {
  useCategoriesQuery,
  useEquipmentItemsQuery,
  useMainCategoriesQuery,
  useTransportVehiclesQuery,
  useVacationsQuery,
} from '@/hooks/use-stammdaten-queries'
import { apiFehlertext } from '@/lib/api-fehlertext'
import { fetchApiData } from '@/lib/api-query'
import type { ApiResponse } from '@/lib/api-types'
import { todayInAppTimezone } from '@/lib/app-timezone'
import type { Faelligkeit, FaelligkeitVorlage, WartungUebersicht } from '@/lib/db/wartung'
import { cacheFaelligkeiten, cacheFaelligkeitVorlagen } from '@/lib/offline-db'
import { getCachedFaelligkeiten, getCachedFaelligkeitVorlagen } from '@/lib/offline-sync'
import { queryKeys } from '@/lib/query-keys'
import { isTransportActiveOn } from '@/lib/transport-types'
import { spaeterMoeglichkeiten } from '@/lib/wartung-termin'
import { vorschlaegeFuer } from '@/lib/wartung-vorschlaege'

const SEITE = '/tools/wartung'

/** Übersicht laden und Termine in IndexedDB spiegeln; offline aus dem Cache gruppieren. */
async function ladeUebersicht(): Promise<WartungUebersicht> {
  try {
    const data = await fetchApiData<WartungUebersicht>('/api/faelligkeiten/dashboard', { cache: 'no-store' })
    await cacheFaelligkeiten([
      ...data.ueberfaellig,
      ...data.bald_faellig,
      ...data.ok,
      ...data.nur_info,
    ]).catch((e) => console.warn('cacheFaelligkeiten failed:', e))
    return data
  } catch (error) {
    const cached = await getCachedFaelligkeiten()
    if (cached.length === 0) throw error
    const d: WartungUebersicht = {
      ueberfaellig: [],
      bald_faellig: [],
      ok: [],
      nur_info: [],
      zuletzt: [],
      ausgeblendet: [],
    }
    for (const item of cached) d[item.ampel_status ?? 'ok'].push(item)
    return d
  }
}

async function ladeVorlagen(): Promise<FaelligkeitVorlage[]> {
  try {
    const data = await fetchApiData<FaelligkeitVorlage[]>('/api/faelligkeit-vorlagen')
    await cacheFaelligkeitVorlagen(data).catch((e) => console.warn('cacheFaelligkeitVorlagen failed:', e))
    return data
  } catch {
    return getCachedFaelligkeitVorlagen()
  }
}

/** Adresse der Seite; Filter und offener Termin stehen in der URL */
function adresse(filter: WartungFilter, termin?: string): string {
  const q = new URLSearchParams()
  if (filter === 'ausruestung' || filter === 'sonstiges') q.set('bereich', filter)
  else if (filter !== 'alles') q.set('transport', filter)
  if (termin) q.set('termin', termin)
  return q.size > 0 ? `${SEITE}?${q}` : SEITE
}

function WartungPageContent() {
  const t = useTranslations('wartung')
  const tCommon = useTranslations('common')
  const { showBottomToast, bottomToast } = useBottomToast()
  const router = useRouter()
  const searchParams = useSearchParams()
  const queryClient = useQueryClient()
  const { canReadWartung, canWriteWartung, loading: authLoading } = useAuth()
  const aktiv = !authLoading && canReadWartung
  const heute = todayInAppTimezone()

  const neuParam = searchParams.get('neu')
  const equipmentParam = searchParams.get('equipment')
  const transportParam = searchParams.get('transport')
  const bereichParam = searchParams.get('bereich')
  // `bearbeiten` steht noch in älteren Links
  const terminId = searchParams.get('termin') ?? searchParams.get('bearbeiten')
  const filter: WartungFilter =
    bereichParam === 'ausruestung' || bereichParam === 'sonstiges'
      ? bereichParam
      : transportParam && !neuParam
        ? transportParam
        : 'alles'

  const uebersichtQuery = useQuery({
    queryKey: queryKeys.faelligkeiten.dashboard,
    enabled: aktiv,
    queryFn: ladeUebersicht,
  })
  const uebersicht = uebersichtQuery.data ?? null
  const laedt = aktiv && uebersichtQuery.isPending
  const termine = useMemo(
    () =>
      uebersicht
        ? [...uebersicht.ueberfaellig, ...uebersicht.bald_faellig, ...uebersicht.ok, ...uebersicht.nur_info]
        : [],
    [uebersicht]
  )

  const { data: equipment, isPending: equipmentLaedt } = useEquipmentItemsQuery()
  const { data: categories } = useCategoriesQuery()
  const { data: mainCategories } = useMainCategoriesQuery()
  const { data: transports } = useTransportVehiclesQuery()
  const { data: urlaube } = useVacationsQuery({ enabled: aktiv })
  const fahrzeuge = useMemo(
    () => transports.filter((f) => isTransportActiveOn(f, heute) && vorschlaegeFuer(f).length > 0),
    [transports, heute]
  )

  const [dialog, setDialog] = useState<TerminDialogStart | null>(null)
  const [erledigt, setErledigt] = useState<Faelligkeit | null>(null)
  const [spaeter, setSpaeter] = useState<Faelligkeit | null>(null)
  const [loeschen, setLoeschen] = useState<Faelligkeit | null>(null)
  const [stand, setStand] = useState(0)

  const vorlagenQuery = useQuery({
    queryKey: queryKeys.faelligkeitVorlagen.list,
    enabled: aktiv && (canWriteWartung || terminId != null),
    queryFn: ladeVorlagen,
  })
  const vorlagen = vorlagenQuery.data ?? []

  // Erledigte einmalige Termine stehen nicht mehr in der Übersicht
  const ausUebersicht = terminId ? termine.find((f) => f.id === terminId) : undefined
  const einzelQuery = useQuery({
    queryKey: [...queryKeys.faelligkeiten.all, 'termin', terminId],
    enabled: aktiv && terminId != null && !laedt && !ausUebersicht,
    queryFn: () => fetchApiData<Faelligkeit>(`/api/faelligkeiten/${encodeURIComponent(terminId ?? '')}`, { cache: 'no-store' }),
    retry: false,
  })
  const termin = ausUebersicht ?? (terminId ? einzelQuery.data : undefined)

  useEffect(() => {
    if (!authLoading && !canReadWartung) router.replace('/')
  }, [authLoading, canReadWartung, router])

  // Öffnen und Schließen ohne Serveranfrage; zurück an dieselbe Stelle der Liste
  const ausListe = useRef(false)
  const listenPosition = useRef(0)
  const oeffne = (id: string) => {
    ausListe.current = true
    listenPosition.current = window.scrollY
    window.history.pushState(null, '', adresse(filter, id))
  }
  const schliesse = useCallback(() => {
    if (ausListe.current) window.history.back()
    else window.history.replaceState(null, '', adresse(filter))
  }, [filter])
  useEffect(() => {
    if (terminId) {
      window.scrollTo(0, 0)
    } else if (ausListe.current) {
      ausListe.current = false
      window.scrollTo(0, listenPosition.current)
    }
  }, [terminId])

  const aktualisiere = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.faelligkeiten.all })
    setStand((s) => s + 1)
  }

  const meldeErledigt = async (item: Faelligkeit, naechster: string | null) => {
    await aktualisiere()
    showBottomToast(
      naechster && naechster > heute
        ? t('meldung.erledigtBis', { name: item.name, datum: tagMonatJahr(naechster) })
        : t('meldung.erledigt', { name: item.name })
    )
  }

  const blendeAus = async (ausgeblendet: string[]) => {
    const vorher = queryClient.getQueryData<WartungUebersicht>(queryKeys.faelligkeiten.dashboard)
    const setze = (wert: string[]) =>
      queryClient.setQueryData<WartungUebersicht>(queryKeys.faelligkeiten.dashboard, (d) =>
        d ? { ...d, ausgeblendet: wert } : d
      )
    setze(ausgeblendet)
    try {
      const res = await fetch('/api/faelligkeiten/vorschlaege', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ausgeblendet }),
      })
      const json = (await res.json()) as ApiResponse<unknown>
      if (res.ok && json.success) return
      toast.error(tCommon('saveFailed'), { description: apiFehlertext(json) })
    } catch {
      toast.error(tCommon('saveFailed'), { description: tCommon('networkError') })
    }
    setze(vorher?.ausgeblendet ?? [])
  }

  const loesche = async () => {
    if (!loeschen) return
    const { id } = loeschen
    setLoeschen(null)
    try {
      const res = await fetch(`/api/faelligkeiten/${id}`, { method: 'DELETE' })
      const json = (await res.json()) as ApiResponse<unknown>
      if (!res.ok || !json.success) {
        toast.error(tCommon('deleteFailed'), { description: apiFehlertext(json) })
        return
      }
      schliesse()
      await queryClient.invalidateQueries({ queryKey: queryKeys.faelligkeiten.dashboard })
    } catch (error) {
      console.error('Termin löschen fehlgeschlagen:', error)
      toast.error(tCommon('deleteFailed'), { description: tCommon('networkError') })
    }
  }

  // Direkt zum Anlegen, z. B. aus Ausrüstung oder Fahrzeugen
  useEffect(() => {
    if (laedt || neuParam !== '1' || !canWriteWartung) return
    if (equipmentParam && equipmentLaedt) return
    setDialog(
      equipmentParam
        ? {
            art: 'neu',
            equipmentId: equipmentParam,
            equipmentName: equipment.find((e) => e.id === equipmentParam)?.was,
          }
        : { art: 'neu', transportId: transportParam ?? undefined }
    )
    window.history.replaceState(null, '', SEITE)
  }, [neuParam, equipmentParam, transportParam, laedt, canWriteWartung, equipment, equipmentLaedt])

  if (authLoading || !canReadWartung) return <WartungLaedt />

  const detailOffen = terminId != null
  const dialoge = (
    <>
      {canWriteWartung && !detailOffen && (
        <BrandFab
          onClick={() =>
            setDialog({
              art: 'neu',
              transportId: fahrzeuge.some((f) => f.id === filter) ? filter : filter === 'ausruestung' ? null : undefined,
            })
          }
          aria-label={t('create')}
        />
      )}
      <TerminDialog
        start={dialog}
        heute={heute}
        fahrzeuge={fahrzeuge}
        termine={termine}
        vorlagen={vorlagen}
        stammdaten={{ equipment, categories, mainCategories, transports }}
        onClose={() => setDialog(null)}
        onGespeichert={(name) => {
          void aktualisiere()
          showBottomToast(t('meldung.gespeichert', { name }))
        }}
        onOeffnen={(f) => {
          setDialog(null)
          // Der Drawer nimmt beim Schließen seinen eigenen Verlaufseintrag zurück
          window.setTimeout(() => oeffne(f.id), 100)
        }}
      />
      <ErledigtDialog
        termin={erledigt}
        heute={heute}
        spaeterMoeglich={erledigt != null && spaeterMoeglichkeiten(erledigt, urlaube, heute) != null}
        onSpaeter={() => {
          setSpaeter(erledigt)
          setErledigt(null)
        }}
        onClose={() => setErledigt(null)}
        onErledigt={(item, naechster) => void meldeErledigt(item, naechster)}
      />
      <SpaeterDialog
        termin={spaeter}
        urlaube={urlaube}
        heute={heute}
        onClose={() => setSpaeter(null)}
        onGespeichert={(item, ab) => {
          void aktualisiere()
          showBottomToast(t('meldung.spaeter', { name: item.name, datum: tagMitWochentag(ab) }))
        }}
      />
      <ConfirmDialog
        open={!!loeschen}
        onOpenChange={(o) => !o && setLoeschen(null)}
        title={t('confirmDelete.title')}
        description={loeschen ? t('confirmDelete.description', { name: loeschen.name }) : ''}
        onConfirm={() => void loesche()}
      />
      {bottomToast}
    </>
  )

  return (
    <PageShell rahmen containerClassName="space-y-6" afterContent={dialoge}>
      <PageHeader
        title={detailOffen ? (termin?.name ?? t('title')) : t('title')}
        hilfe={detailOffen ? undefined : 'wartung'}
        leading={
          detailOffen ? (
            <Button variant="ghost" size="icon" className="shrink-0" onClick={schliesse} aria-label={t('detail.zurueck')}>
              <ArrowLeft className="h-5 w-5" />
            </Button>
          ) : undefined
        }
        actions={
          termin && canWriteWartung ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={tCommon('actions')}>
                  <MoreVertical className="h-5 w-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setDialog({ art: 'bearbeiten', termin })}>
                  <Pencil className="mr-2 h-4 w-4" />
                  {tCommon('edit')}
                </DropdownMenuItem>
                <DropdownMenuItem className="text-destructive" onSelect={() => setLoeschen(termin)}>
                  <Trash2 className="mr-2 h-4 w-4" />
                  {tCommon('delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : undefined
        }
      />

      {laedt || (detailOffen && !termin && einzelQuery.isLoading) ? (
        <WartungSkeleton label={t('loading')} />
      ) : detailOffen ? (
        termin ? (
          <TerminDetail
            termin={termin}
            heute={heute}
            urlaube={urlaube}
            fahrzeuge={transports}
            vorlagen={vorlagen}
            stand={stand}
            darfAendern={canWriteWartung}
            onErledigt={() => setErledigt(termin)}
            onSpaeter={() => setSpaeter(termin)}
            onGeaendert={() => void aktualisiere()}
          />
        ) : (
          <p className="text-muted-foreground">{t('detail.nichtGefunden')}</p>
        )
      ) : uebersicht ? (
        <WartungUebersichtAnsicht
          termine={termine}
          zuletzt={uebersicht.zuletzt}
          ausgeblendet={uebersicht.ausgeblendet}
          filter={filter}
          onFilter={(f) => window.history.replaceState(null, '', adresse(f))}
          alleFahrzeuge={transports}
          fahrzeuge={fahrzeuge}
          urlaube={urlaube}
          heute={heute}
          darfAendern={canWriteWartung}
          terminHref={(id) => adresse(filter, id)}
          onOeffnen={oeffne}
          onErledigt={setErledigt}
          onSpaeter={setSpaeter}
          onAnlegen={(fahrzeug, vorschlag) => setDialog({ art: 'neu', transportId: fahrzeug.id, vorschlag })}
          onAusgeblendet={(liste) => void blendeAus(liste)}
        />
      ) : null}
    </PageShell>
  )
}

function WartungLaedt() {
  const t = useTranslations('wartung')
  return (
    <SeiteLaedt title={t('title')}>
      <WartungSkeleton label={t('loading')} />
    </SeiteLaedt>
  )
}

export default function WartungPage() {
  return (
    <Suspense fallback={<WartungLaedt />}>
      <WartungPageContent />
    </Suspense>
  )
}
