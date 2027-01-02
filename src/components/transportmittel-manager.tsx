'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState, useEffect, useMemo, useRef } from 'react'
import { toast } from 'sonner'
import { FeldFehler, useFeldFehler } from '@/components/ui/feld-fehler'
import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { WeightInput } from '@/components/ui/weight-input'
import { CalendarDatePicker } from '@/components/ui/calendar-date-picker'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Trash2, Plus, ChevronDown, ChevronRight } from 'lucide-react'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { BrandFab } from '@/components/brand-fab'
import {
  EMPTY_ILLUSTRATION_CLASS,
  TransportEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import type { TransportVehicleWithFestgewicht } from '@/lib/db/transport'
import {
  TransportVehicle,
  TransportVehicleFestgewichtManuell,
  type Mitreisender,
  type MitreisendenGruppe,
} from '@/lib/db/types'
import type { ApiResponse } from '@/lib/api-types'
import { cn, formatWeightForDisplay, parseWeightInput } from '@/lib/utils'
import { useAuth } from '@/components/auth-provider'
import {
  TRANSPORT_ICON_OPTIONS,
  resolveTransportIconKeyForForm,
} from '@/lib/transport-icons'
import {
  FAHRZEUGTYPEN,
  FAHRZEUGTYP_LABELS,
  iconKeyFromFahrzeugtyp,
  isAnbau,
  isFahrzeugtyp,
  isGezogen,
  isTransportActiveOn,
  isZugfaehig,
  supportsGrundriss,
  type Fahrzeugtyp,
} from '@/lib/transport-types'
import { todayInAppTimezone } from '@/lib/app-timezone'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Checkbox } from '@/components/ui/checkbox'
import { emptyForm, groupVehiclesByTyp, type FormState } from '@/components/transportmittel/form-state'
import { VehicleSection } from '@/components/transportmittel/vehicle-section'
import { useWohnwagenKatalog } from '@/components/transportmittel/use-wohnwagen-katalog'
import { compareText } from '@/lib/i18n/format'

interface TransportmittelManagerProps {
  vehicles: (TransportVehicleWithFestgewicht | TransportVehicle)[]
  onRefresh: () => void
}

export function TransportmittelManager({ vehicles, onRefresh }: TransportmittelManagerProps) {
  const tm = useTranslations('transportmittel')
  const tc = useTranslations('common')
  const router = useRouter()
  const { canWriteWartung } = useAuth()
  const [showDialog, setShowDialog] = useState(false)
  const [editingVehicle, setEditingVehicle] = useState<TransportVehicle | null>(null)
  const [deleteVehicleId, setDeleteVehicleId] = useState<string | null>(null)
  const [deleteMode, setDeleteMode] = useState<'inactivate' | 'delete'>('inactivate')
  const [deleteUsageLoading, setDeleteUsageLoading] = useState(false)
  const [deleteInUse, setDeleteInUse] = useState<boolean | null>(null)
  const [replaceVehicle, setReplaceVehicle] = useState<TransportVehicle | null>(null)
  const [tauschdatum, setTauschdatum] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [aktivDatesExpanded, setAktivDatesExpanded] = useState(false)
  const [wartungCountByTransportId, setWartungCountByTransportId] = useState<Map<string, number>>(
    new Map()
  )
  const [form, setForm] = useState<FormState>(emptyForm)
  const [manuellEntries, setManuellEntries] = useState<TransportVehicleFestgewichtManuell[]>([])
  const [festgewichtEquipment, setFestgewichtEquipment] = useState<
    Array<{ id: string; was: string; einzelgewicht: number; standard_anzahl: number; gesamtgewicht: number }>
  >([])
  const [festInstalliertExpanded, setFestInstalliertExpanded] = useState(false)
  const [mitreisende, setMitreisende] = useState<Mitreisender[]>([])
  const [gruppen, setGruppen] = useState<MitreisendenGruppe[]>([])
  const [personWeights, setPersonWeights] = useState<Record<string, string>>({})
  const [showWeiterePersonen, setShowWeiterePersonen] = useState(false)
  const festgewichtLoadedRef = useRef(false)

  const anbauMode = isAnbau(form.fahrzeugtyp)
  const zugfaehigMode = isZugfaehig(form.fahrzeugtyp)
  const showStuetzlast = zugfaehigMode || isGezogen(form.fahrzeugtyp)
  const grundrissMode = supportsGrundriss(form.fahrzeugtyp)
  const traegerOptions = vehicles.filter((v) => isZugfaehig(v.fahrzeugtyp))

  const {
    katalogHint,
    setKatalogHint,
    katalogLoading,
    katalogNetLoading,
    katalogImageUrl,
    setKatalogImageUrl,
    katalogId,
    setKatalogId,
    imageCandidates,
    setImageCandidates,
    existingPickUrl,
    setExistingPickUrl,
    imagePickSelection,
    setImagePickSelection,
    imageApplyLoading,
    applyKatalogLookup,
    clearImagePicker,
    refreshKatalogFromNet,
    applySelectedGrundrissImage,
    openExistingImageAdjust,
  } = useWohnwagenKatalog({ form, setForm, grundrissMode, editingVehicle, onRefresh })

  const formIsActive = isTransportActiveOn(
    { aktiv_von: form.aktivVon || null, aktiv_bis: form.aktivBis || null },
    todayInAppTimezone()
  )
  const deleteVehicleName =
    vehicles.find((v) => v.id === deleteVehicleId)?.name ?? tm('thisVehicle')

  const showHaushaltSelect = gruppen.length > 1
  const defaultGruppeId = useMemo(() => {
    const standard = gruppen.find((g) => g.urlaub_standard_mitnehmen)
    return standard?.id ?? gruppen[0]?.id ?? ''
  }, [gruppen])
  const standardGruppeName = useMemo(() => {
    return gruppen.find((g) => g.id === defaultGruppeId)?.name ?? tm('standardHousehold')
  }, [gruppen, defaultGruppeId, tm])

  const { standardGrouped, otherHaushalte } = useMemo(() => {
    if (!showHaushaltSelect || !defaultGruppeId) {
      return {
        standardGrouped: groupVehiclesByTyp(vehicles),
        otherHaushalte: [] as Array<{
          id: string
          name: string
          grouped: ReturnType<typeof groupVehiclesByTyp>
        }>,
      }
    }
    const standardList = vehicles.filter(
      (v) => !v.gruppe_id || v.gruppe_id === defaultGruppeId
    )
    const otherList = vehicles.filter(
      (v) => v.gruppe_id != null && v.gruppe_id !== defaultGruppeId
    )
    const byGruppe = new Map<string, (TransportVehicleWithFestgewicht | TransportVehicle)[]>()
    for (const v of otherList) {
      const gid = v.gruppe_id!
      const arr = byGruppe.get(gid) ?? []
      arr.push(v)
      byGruppe.set(gid, arr)
    }
    const otherHaushalte = [...byGruppe.entries()]
      .map(([id, list]) => ({
        id,
        name: list[0]?.gruppe_name ?? gruppen.find((g) => g.id === id)?.name ?? tm('household'),
        grouped: groupVehiclesByTyp(list),
      }))
      .sort((a, b) => compareText(a.name, b.name))
    return {
      standardGrouped: groupVehiclesByTyp(standardList),
      otherHaushalte,
    }
  }, [vehicles, showHaushaltSelect, defaultGruppeId, gruppen, tm])

  const haushaltPersonen = useMemo(
    () =>
      form.gruppeId
        ? mitreisende.filter((m) => m.gruppe_id === form.gruppeId)
        : mitreisende.filter((m) => m.urlaub_standard_mitnehmen),
    [mitreisende, form.gruppeId]
  )
  const anderePersonen = useMemo(
    () =>
      form.gruppeId
        ? mitreisende.filter((m) => m.gruppe_id !== form.gruppeId)
        : mitreisende.filter((m) => !m.urlaub_standard_mitnehmen),
    [mitreisende, form.gruppeId]
  )
  const visiblePersonen = showWeiterePersonen
    ? [...haushaltPersonen, ...anderePersonen]
    : haushaltPersonen

  const loadFestgewicht = async (transportId: string) => {
    festgewichtLoadedRef.current = false
    try {
      const res = await fetch(`/api/transport-vehicles/festgewicht?transportId=${transportId}`)
      const data = (await res.json()) as ApiResponse<{
        manuell: TransportVehicleFestgewichtManuell[]
        equipment: Array<{
          id: string
          was: string
          einzelgewicht: number
          standard_anzahl: number
          gesamtgewicht: number
        }>
      }>
      if (data.success && data.data) {
        setManuellEntries(data.data.manuell)
        setFestgewichtEquipment(data.data.equipment ?? [])
        festgewichtLoadedRef.current = true
      }
    } catch (e) {
      console.error('Failed to load festgewicht:', e)
    }
  }

  const loadMitreisende = async () => {
    try {
      const res = await fetch('/api/mitreisende?includeGroups=1')
      const data = (await res.json()) as ApiResponse<Mitreisender[]>
      if (data.success && data.data) {
        setMitreisende(data.data)
        const weights: Record<string, string> = {}
        for (const m of data.data) {
          weights[m.id] =
            m.koerpergewicht != null && m.koerpergewicht > 0 ? String(m.koerpergewicht) : ''
        }
        setPersonWeights(weights)
      }
    } catch {
      /* ignore */
    }
  }

  const loadGruppen = async () => {
    try {
      const res = await fetch('/api/mitreisenden-gruppen')
      const data = (await res.json()) as ApiResponse<MitreisendenGruppe[]>
      if (data.success && data.data) setGruppen(data.data)
    } catch {
      /* ignore */
    }
  }

  useEffect(() => {
    void loadGruppen()
  }, [])

  useEffect(() => {
    if (vehicles.length === 0) {
      setWartungCountByTransportId(new Map())
      return
    }
    const ids = vehicles.map((v) => v.id).join(',')
    void fetch(`/api/faelligkeiten/transport-summary?ids=${encodeURIComponent(ids)}`)
      .then((r) => r.json())
      .then((raw: unknown) => {
        const data = raw as ApiResponse<Record<string, number>>
        if (data.success && data.data) {
          setWartungCountByTransportId(new Map(Object.entries(data.data)))
        }
      })
      .catch(() => {})
  }, [vehicles])

  useEffect(() => {
    if (editingVehicle && showDialog) {
      void loadFestgewicht(editingVehicle.id)
      if (isZugfaehig(editingVehicle.fahrzeugtyp)) {
        void loadMitreisende()
      }
      setShowWeiterePersonen(false)
    } else {
      setManuellEntries([])
      setFestgewichtEquipment([])
      setFestInstalliertExpanded(false)
      festgewichtLoadedRef.current = false
      setShowWeiterePersonen(false)
    }
  }, [editingVehicle, showDialog])

  const handleWartung = (vehicle: TransportVehicle) => {
    const count = wartungCountByTransportId.get(vehicle.id) ?? 0
    if (count > 0) {
      router.push(`/tools/wartung?transport=${encodeURIComponent(vehicle.id)}`)
    } else {
      router.push(`/tools/wartung?neu=1&transport=${encodeURIComponent(vehicle.id)}`)
    }
  }

  const { melde, leere, feld, meldung } = useFeldFehler<
    'name' | 'eigengewicht' | 'traglast' | 'zulGesamt' | 'laenge' | 'breite' | 'tauschdatum'
  >()
  useEffect(() => leere(), [showDialog, editingVehicle, replaceVehicle, leere])

  const buildPayload = () => {
    const name = form.name.trim()
    const eigen = parseWeightInput(form.eigengewicht)
    if (!name) return { error: { name: tm('validation.name') } }
    if (eigen === null || eigen < 0) return { error: { eigengewicht: tm('validation.eigengewicht') } }

    if (anbauMode) {
      const trag = parseWeightInput(form.maxTraglast)
      if (trag === null || trag <= 0) return { error: { traglast: tm('validation.traglast') } }
      return {
        payload: {
          name,
          fahrzeugtyp: form.fahrzeugtyp,
          hersteller: form.hersteller.trim() || null,
          modell: form.modell.trim() || null,
          baujahr: null,
          laengeM: null,
          breiteM: null,
          icon: form.icon || iconKeyFromFahrzeugtyp(form.fahrzeugtyp),
          eigengewicht: eigen,
          maxTraglast: trag,
          zulGesamtgewicht: eigen + trag,
          aktivVon: form.aktivVon || null,
          aktivBis: form.aktivBis || null,
          traegerTransportId: form.traegerTransportId || null,
          maxStuetzlast: null,
          gruppeId: form.gruppeId || defaultGruppeId || null,
          urlaubStandard: form.urlaubStandard,
        },
      }
    }

    const zul = parseWeightInput(form.zulGesamtgewicht)
    if (zul === null || zul <= 0) return { error: { zulGesamt: tm('validation.zulGesamt') } }
    const stuetz = parseWeightInput(form.maxStuetzlast)
    const baujahrRaw = form.baujahr.trim() ? Number(form.baujahr.trim()) : null
    const laengeRaw = form.laengeM.trim() ? Number(form.laengeM.replace(',', '.')) : null
    const breiteRaw = form.breiteM.trim() ? Number(form.breiteM.replace(',', '.')) : null
    if (supportsGrundriss(form.fahrzeugtyp)) {
      if (laengeRaw != null && (!Number.isFinite(laengeRaw) || laengeRaw <= 0 || laengeRaw > 15)) {
        return { error: { laenge: tm('validation.laenge') } }
      }
      if (breiteRaw != null && (!Number.isFinite(breiteRaw) || breiteRaw <= 0 || breiteRaw > 15)) {
        return { error: { breite: tm('validation.breite') } }
      }
      if ((laengeRaw == null) !== (breiteRaw == null)) {
        return { error: { laenge: tm('validation.laengeBreite') } }
      }
    }
    return {
      payload: {
        name,
        fahrzeugtyp: form.fahrzeugtyp,
        hersteller: form.hersteller.trim() || null,
        modell: form.modell.trim() || null,
        baujahr:
          supportsGrundriss(form.fahrzeugtyp) && baujahrRaw != null && Number.isFinite(baujahrRaw)
            ? baujahrRaw
            : null,
        laengeM: supportsGrundriss(form.fahrzeugtyp) ? laengeRaw : null,
        breiteM: supportsGrundriss(form.fahrzeugtyp) ? breiteRaw : null,
        icon: form.icon || iconKeyFromFahrzeugtyp(form.fahrzeugtyp),
        eigengewicht: eigen,
        zulGesamtgewicht: zul,
        maxStuetzlast: stuetz != null && stuetz > 0 ? stuetz : null,
        maxTraglast: null,
        aktivVon: form.aktivVon || null,
        aktivBis: form.aktivBis || null,
        traegerTransportId: null,
        gruppeId: form.gruppeId || defaultGruppeId || null,
        urlaubStandard: form.urlaubStandard,
      },
    }
  }

  /** Differentielles Sync – nie „alles löschen“, wenn Laden fehlgeschlagen ist. */
  const syncFestgewichte = async (transportId: string) => {
    if (!festgewichtLoadedRef.current) return
    const resFest = await fetch(`/api/transport-vehicles/festgewicht?transportId=${transportId}`)
    const dataFest = (await resFest.json()) as ApiResponse<{
      manuell: TransportVehicleFestgewichtManuell[]
    }>
    const prevManuell = dataFest.success && dataFest.data ? dataFest.data.manuell : []
    const keepIds = new Set(
      manuellEntries.filter((e) => e.id && e.titel.trim()).map((e) => e.id)
    )

    for (const e of prevManuell) {
      if (!keepIds.has(e.id)) {
        await fetch(`/api/transport-vehicles/festgewicht-manuell?id=${e.id}`, { method: 'DELETE' })
      }
    }
    for (const e of manuellEntries) {
      if (!e.titel.trim()) continue
      const gewicht = e.gewicht >= 0 ? e.gewicht : 0
      if (e.id && keepIds.has(e.id)) {
        const prev = prevManuell.find((p) => p.id === e.id)
        if (prev && prev.titel === e.titel.trim() && prev.gewicht === gewicht) continue
        await fetch('/api/transport-vehicles/festgewicht-manuell', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: e.id, titel: e.titel.trim(), gewicht }),
        })
      } else if (!e.id) {
        await fetch('/api/transport-vehicles/festgewicht-manuell', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transportId,
            titel: e.titel.trim(),
            gewicht,
          }),
        })
      }
    }
  }

  const savePersonWeights = async () => {
    if (!zugfaehigMode) return
    // Nur sichtbare / relevante Personen speichern (Standard + ggf. weitere)
    const toSave = showWeiterePersonen ? mitreisende : haushaltPersonen
    for (const m of toSave) {
      const raw = personWeights[m.id]
      const parsed = raw != null && raw !== '' ? parseWeightInput(raw) : null
      const next = parsed != null && parsed > 0 ? parsed : null
      const prev = m.koerpergewicht != null && m.koerpergewicht > 0 ? m.koerpergewicht : null
      if (next === prev) continue
      await fetch('/api/mitreisende', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: m.id,
          name: m.name,
          userId: m.user_id ?? null,
          gruppeId: m.gruppe_id ?? null,
          personentyp: m.personentyp,
          farbe: m.farbe ?? null,
          koerpergewicht: next,
        }),
      })
    }
  }

  const handleCreate = async () => {
    const built = buildPayload()
    if ('error' in built && built.error) {
      melde(built.error)
      return
    }
    if (!('payload' in built) || !built.payload) return
    setIsLoading(true)
    try {
      const res = await fetch('/api/transport-vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(built.payload),
      })
      const data = (await res.json()) as ApiResponse<{ id: string }>
      if (data.success && data.data?.id) {
        const newId = data.data.id
        for (const e of manuellEntries) {
          if (!e.titel.trim()) continue
          await fetch('/api/transport-vehicles/festgewicht-manuell', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              transportId: newId,
              titel: e.titel.trim(),
              gewicht: e.gewicht,
            }),
          })
        }
        setShowDialog(false)
        resetForm()
        onRefresh()
      } else {
        toast.error(tc('createError'), { description: apiFehlertext(data) })
      }
    } catch (error) {
      console.error('Failed to create transport vehicle:', error)
      toast.error(tc('createError'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleUpdate = async () => {
    if (!editingVehicle) return
    const built = buildPayload()
    if ('error' in built && built.error) {
      melde(built.error)
      return
    }
    if (!('payload' in built) || !built.payload) return
    setIsLoading(true)
    try {
      const res = await fetch('/api/transport-vehicles', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editingVehicle.id, ...built.payload }),
      })
      const data = (await res.json()) as ApiResponse<unknown>
      if (data.success) {
        try {
          await syncFestgewichte(editingVehicle.id)
        } catch (festErr) {
          console.warn('Festgewicht-Sync fehlgeschlagen:', festErr)
        }
        try {
          await savePersonWeights()
        } catch (pwErr) {
          console.warn('Personengewichte-Sync fehlgeschlagen:', pwErr)
        }
        setShowDialog(false)
        setEditingVehicle(null)
        resetForm()
        onRefresh()
      } else {
        toast.error(tc('updateError'), { description: apiFehlertext(data) })
      }
    } catch (error) {
      console.error('Failed to update transport vehicle:', error)
      toast.error(tc('updateError'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleReplace = async () => {
    if (!replaceVehicle || !tauschdatum) {
      melde({ tauschdatum: tm('tauschdatumRequired') })
      return
    }
    const built = buildPayload()
    if ('error' in built && built.error) {
      melde(built.error)
      return
    }
    if (!('payload' in built) || !built.payload) return
    setIsLoading(true)
    try {
      const res = await fetch('/api/transport-vehicles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...built.payload,
          replaceOfId: replaceVehicle.id,
          tauschdatum,
        }),
      })
      const data = (await res.json()) as ApiResponse<{ id: string }>
      if (data.success) {
        setReplaceVehicle(null)
        setTauschdatum('')
        resetForm()
        onRefresh()
      } else {
        toast.error(tc('replaceError'), { description: apiFehlertext(data) })
      }
    } catch (error) {
      console.error('Failed to replace transport vehicle:', error)
      toast.error(tc('replaceError'))
    } finally {
      setIsLoading(false)
    }
  }

  const resetForm = () => {
    setForm(emptyForm(defaultGruppeId))
    setManuellEntries([])
  }

  const handleDelete = (id: string) => {
    setDeleteVehicleId(id)
    setDeleteInUse(null)
    setDeleteMode('inactivate')
    setDeleteUsageLoading(true)
    void fetch(`/api/transport-vehicles?usageId=${encodeURIComponent(id)}`)
      .then((r) => r.json())
      .then((raw: unknown) => {
        const data = raw as ApiResponse<{ inUse: boolean }>
        const inUse = !!(data.success && data.data?.inUse)
        setDeleteInUse(inUse)
        setDeleteMode(inUse ? 'inactivate' : 'delete')
      })
      .catch(() => {
        setDeleteInUse(true)
        setDeleteMode('inactivate')
      })
      .finally(() => setDeleteUsageLoading(false))
  }

  const executeDeleteOrInactivate = async () => {
    if (!deleteVehicleId) return
    setIsLoading(true)
    try {
      if (deleteMode === 'inactivate') {
        const res = await fetch('/api/transport-vehicles', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: deleteVehicleId, action: 'inactivate' }),
        })
        const data = (await res.json()) as ApiResponse<unknown>
        if (data.success) {
          setDeleteVehicleId(null)
          onRefresh()
        } else {
          toast.error(tm('inactivateFailed'), { description: apiFehlertext(data) })
        }
      } else {
        const res = await fetch(`/api/transport-vehicles?id=${deleteVehicleId}`, {
          method: 'DELETE',
        })
        const data = (await res.json()) as ApiResponse<unknown>
        if (data.success) {
          setDeleteVehicleId(null)
          onRefresh()
        } else {
          toast.error(tc('deleteError'), { description: apiFehlertext(data) })
        }
      }
    } catch (error) {
      console.error('Failed to remove transport vehicle:', error)
      toast.error(deleteMode === 'inactivate' ? tm('inactivateFailed') : tc('deleteError'))
    } finally {
      setIsLoading(false)
    }
  }

  const openEdit = (vehicle: TransportVehicle) => {
    setEditingVehicle(vehicle)
    setReplaceVehicle(null)
    setAktivDatesExpanded(false)
    const typ = isFahrzeugtyp(vehicle.fahrzeugtyp) ? vehicle.fahrzeugtyp : 'auto'
    setForm({
      name: vehicle.name,
      fahrzeugtyp: typ,
      icon: resolveTransportIconKeyForForm(
        vehicle.icon ?? iconKeyFromFahrzeugtyp(typ),
        vehicle.name
      ),
      hersteller: vehicle.hersteller ?? '',
      modell: vehicle.modell ?? '',
      baujahr: vehicle.baujahr != null ? String(vehicle.baujahr) : '',
      laengeM: vehicle.laenge_m != null ? String(vehicle.laenge_m) : '',
      breiteM: vehicle.breite_m != null ? String(vehicle.breite_m) : '',
      zulGesamtgewicht: String(vehicle.zul_gesamtgewicht),
      eigengewicht: String(vehicle.eigengewicht),
      maxStuetzlast: vehicle.max_stuetzlast != null ? String(vehicle.max_stuetzlast) : '',
      maxTraglast:
        vehicle.max_traglast != null
          ? String(vehicle.max_traglast)
          : isAnbau(typ)
            ? String(Math.max(vehicle.zul_gesamtgewicht - vehicle.eigengewicht, 0))
            : '',
      aktivVon: vehicle.aktiv_von ?? '',
      aktivBis: vehicle.aktiv_bis ?? '',
      traegerTransportId: vehicle.traeger_transport_id ?? '',
      gruppeId: vehicle.gruppe_id ?? defaultGruppeId,
      urlaubStandard: !!vehicle.urlaub_standard,
    })
    setKatalogHint(null)
    setKatalogId(null)
    clearImagePicker()
    setKatalogImageUrl(
      vehicle.grundriss_bild_r2_key
        ? `/api/transport-vehicles/${encodeURIComponent(vehicle.id)}/grundriss-image?t=${Date.now()}`
        : null
    )
    setShowDialog(true)
  }

  const openNew = () => {
    setEditingVehicle(null)
    setReplaceVehicle(null)
    setAktivDatesExpanded(false)
    const today = todayInAppTimezone()
    setForm({ ...emptyForm(defaultGruppeId), aktivVon: today })
    setManuellEntries([])
    festgewichtLoadedRef.current = true
    setKatalogHint(null)
    setKatalogId(null)
    clearImagePicker()
    setKatalogImageUrl(null)
    setShowDialog(true)
  }

  const openReplace = (vehicle: TransportVehicle) => {
    setReplaceVehicle(vehicle)
    setEditingVehicle(null)
    setAktivDatesExpanded(false)
    const typ = isFahrzeugtyp(vehicle.fahrzeugtyp) ? vehicle.fahrzeugtyp : 'auto'
    const swap = todayInAppTimezone()
    setForm({
      name: vehicle.name,
      fahrzeugtyp: typ,
      icon: resolveTransportIconKeyForForm(
        vehicle.icon ?? iconKeyFromFahrzeugtyp(typ),
        vehicle.name
      ),
      hersteller: vehicle.hersteller ?? '',
      modell: vehicle.modell ?? '',
      baujahr: vehicle.baujahr != null ? String(vehicle.baujahr) : '',
      laengeM: vehicle.laenge_m != null ? String(vehicle.laenge_m) : '',
      breiteM: vehicle.breite_m != null ? String(vehicle.breite_m) : '',
      zulGesamtgewicht: String(vehicle.zul_gesamtgewicht),
      eigengewicht: String(vehicle.eigengewicht),
      maxStuetzlast: vehicle.max_stuetzlast != null ? String(vehicle.max_stuetzlast) : '',
      maxTraglast: '',
      // Server setzt aktivVon = Tauschdatum; Form spiegelt das für die Statusanzeige
      aktivVon: swap,
      aktivBis: '',
      traegerTransportId: '',
      gruppeId: vehicle.gruppe_id ?? defaultGruppeId,
      urlaubStandard: !!vehicle.urlaub_standard,
    })
    setKatalogHint(null)
    setKatalogId(null)
    clearImagePicker()
    setKatalogImageUrl(null)
    setTauschdatum(swap)
    festgewichtLoadedRef.current = true
    setShowDialog(true)
  }

  const addManuellEntry = () => {
    setManuellEntries([...manuellEntries, { id: '', transport_id: '', titel: '', gewicht: 0, created_at: '' }])
  }
  const updateManuellEntry = (idx: number, field: 'titel' | 'gewicht', value: string | number) => {
    const next = [...manuellEntries]
    const e = next[idx]
    if (!e) return
    if (field === 'titel') e.titel = String(value)
    else e.gewicht = typeof value === 'number' ? value : parseFloat(String(value)) || 0
    setManuellEntries(next)
  }
  const removeManuellEntry = (idx: number) => {
    setManuellEntries(manuellEntries.filter((_, i) => i !== idx))
  }
  const deleteManuellEntry = async (idx: number) => {
    const e = manuellEntries[idx]
    if (!e?.id) {
      removeManuellEntry(idx)
      return
    }
    const res = await fetch(`/api/transport-vehicles/festgewicht-manuell?id=${e.id}`, {
      method: 'DELETE',
    })
    const data = (await res.json()) as ApiResponse<unknown>
    if (data.success) {
      removeManuellEntry(idx)
      onRefresh()
    }
  }

  const dialogTitle = replaceVehicle
    ? tm('dialog.replace')
    : editingVehicle
      ? tm('dialog.edit')
      : tm('dialog.new')

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        {vehicles.length === 0 ? (
          <BrandEmptyState
            className="min-h-[36vh] py-10"
            illustration={<TransportEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />}
            title={tm('emptyTitle')}
            description={tm('emptyDescription')}
          />
        ) : (
          <div className="space-y-6">
            {showHaushaltSelect ? (
              <div className="flex flex-wrap items-center gap-2 pb-0.5">
                <p className="text-sm font-semibold text-brand-heading">{standardGruppeName}</p>
                <span className="inline-flex items-center rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-brand-heading">
                  {tm('standardBadge')}
                </span>
              </div>
            ) : null}
            <VehicleSection
              title={tm('section.zug')}
              vehicles={standardGrouped.zug}
              onEdit={openEdit}
              onDelete={handleDelete}
              onReplace={openReplace}
              onWartung={handleWartung}
              wartungCountByTransportId={wartungCountByTransportId}
              canManageWartung={canWriteWartung}
              showHaushalt={false}
            />
            <VehicleSection
              title={tm('section.gezogen')}
              vehicles={standardGrouped.gezogen}
              onEdit={openEdit}
              onDelete={handleDelete}
              onReplace={openReplace}
              onWartung={handleWartung}
              wartungCountByTransportId={wartungCountByTransportId}
              canManageWartung={canWriteWartung}
              showHaushalt={false}
            />
            <VehicleSection
              title={tm('section.anbau')}
              vehicles={standardGrouped.anbau}
              onEdit={openEdit}
              onDelete={handleDelete}
              onReplace={openReplace}
              onWartung={handleWartung}
              wartungCountByTransportId={wartungCountByTransportId}
              canManageWartung={canWriteWartung}
              showHaushalt={false}
            />

            {otherHaushalte.length > 0 ? (
              <div className="space-y-5 rounded-xl border border-dashed border-muted-foreground/30 bg-muted/25 px-3 py-4 sm:px-4">
                <p className="text-sm font-medium text-muted-foreground">{tm('otherHouseholds')}</p>
                {otherHaushalte.map((haushalt) => (
                  <div key={haushalt.id} className="space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground border-b border-dashed border-muted-foreground/25 pb-1">
                      {haushalt.name}
                    </p>
                    <VehicleSection
                      title={tm('section.zug')}
                      vehicles={haushalt.grouped.zug}
                      onEdit={openEdit}
                      onDelete={handleDelete}
                      onReplace={openReplace}
                      onWartung={handleWartung}
                      wartungCountByTransportId={wartungCountByTransportId}
                      canManageWartung={canWriteWartung}
                      showHaushalt={false}
                      isOtherHaushalt
                    />
                    <VehicleSection
                      title={tm('section.gezogen')}
                      vehicles={haushalt.grouped.gezogen}
                      onEdit={openEdit}
                      onDelete={handleDelete}
                      onReplace={openReplace}
                      onWartung={handleWartung}
                      wartungCountByTransportId={wartungCountByTransportId}
                      canManageWartung={canWriteWartung}
                      showHaushalt={false}
                      isOtherHaushalt
                    />
                    <VehicleSection
                      title={tm('section.anbau')}
                      vehicles={haushalt.grouped.anbau}
                      onEdit={openEdit}
                      onDelete={handleDelete}
                      onReplace={openReplace}
                      onWartung={handleWartung}
                      wartungCountByTransportId={wartungCountByTransportId}
                      canManageWartung={canWriteWartung}
                      showHaushalt={false}
                      isOtherHaushalt
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </div>

      <BrandFab onClick={openNew} aria-label={tm('add')} />

      <ResponsiveModal
        open={showDialog}
        onOpenChange={(open) => {
          setShowDialog(open)
          if (!open) {
            setReplaceVehicle(null)
            setEditingVehicle(null)
          }
        }}
        title={dialogTitle}
        contentClassName="max-w-2xl max-h-[90vh] overflow-y-auto"
        noPadding
      >
        <div className="space-y-4 px-6 pt-4 pb-6">
          {replaceVehicle && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm space-y-2">
              <p>
                {tm.rich('replaceHint', {
                  name: replaceVehicle.name,
                  strong: (chunks) => <strong>{chunks}</strong>,
                })}
              </p>
              <div>
                <Label>{tm('tauschdatum')}</Label>
                <CalendarDatePicker
                  value={tauschdatum}
                  onChange={(v) => {
                    leere('tauschdatum')
                    setTauschdatum(v)
                    setForm((prev) => ({ ...prev, aktivVon: v }))
                  }}
                  placeholder={tm('tauschdatumPlaceholder')}
                  feld={feld('tauschdatum')}
                />
                <FeldFehler {...meldung('tauschdatum')} />
                <p className="text-xs text-muted-foreground mt-1">
                  {tm('tauschdatumHint')}
                </p>
              </div>
            </div>
          )}

          <div>
            <Label>{tm('fahrzeugtyp')}</Label>
            <Select
              value={form.fahrzeugtyp}
              onValueChange={(v) => {
                const typ = v as Fahrzeugtyp
                setForm((prev) => ({
                  ...prev,
                  fahrzeugtyp: typ,
                  icon: iconKeyFromFahrzeugtyp(typ),
                }))
                if (isZugfaehig(typ) && editingVehicle) {
                  void loadMitreisende()
                }
              }}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FAHRZEUGTYPEN.map((t) => (
                  <SelectItem key={t} value={t}>
                    {FAHRZEUGTYP_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Label htmlFor="vehicle-name">{tm('nameLabel')}</Label>
            <Input
              id="vehicle-name"
              {...feld('name')}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder={tm('namePlaceholder')}
            />
            <FeldFehler {...meldung('name')} />
          </div>

          {showHaushaltSelect && (
            <div>
              <Label>{tm('household')}</Label>
              <Select
                value={form.gruppeId || defaultGruppeId}
                onValueChange={(v) => setForm((prev) => ({ ...prev, gruppeId: v }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder={tm('householdPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {gruppen.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex items-start gap-2 rounded-lg border px-3 py-2.5">
            <Checkbox
              id="urlaub-standard"
              checked={form.urlaubStandard}
              onCheckedChange={(c) => setForm((prev) => ({ ...prev, urlaubStandard: !!c }))}
              className="mt-0.5"
            />
            <Label htmlFor="urlaub-standard" className="cursor-pointer text-sm font-normal">
              {tm('urlaubStandard')}
            </Label>
          </div>

          <div>
            <Label>{tm('icon')}</Label>
            <p className="text-xs text-muted-foreground mb-2">{tm('iconHint')}</p>
            <div className="flex flex-wrap gap-2">
              {TRANSPORT_ICON_OPTIONS.map(({ key, label, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, icon: key }))}
                  className={cn(
                    'flex flex-col items-center gap-1 rounded-lg border-2 px-3 py-2 min-w-[4.5rem] transition-colors',
                    form.icon === key
                      ? 'border-primary bg-primary/5 dark:bg-primary/15'
                      : 'border-subtle hover:border-gray-300 dark:hover:border-white/20'
                  )}
                  aria-pressed={form.icon === key}
                  title={label}
                >
                  <Icon className="h-5 w-5 text-brand-heading" strokeWidth={1.75} />
                  <span className="text-[10px] font-medium text-muted-foreground">{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>{tm('hersteller')}</Label>
              <Input
                value={form.hersteller}
                onChange={(e) => setForm({ ...form, hersteller: e.target.value })}
                placeholder={tm('herstellerPlaceholder')}
              />
            </div>
            <div>
              <Label>{tm('modell')}</Label>
              <Input
                value={form.modell}
                onChange={(e) => setForm({ ...form, modell: e.target.value })}
                placeholder={tm('modellPlaceholder')}
              />
            </div>
          </div>

          {grundrissMode && (
            <div className="space-y-3 rounded-lg border border-border p-3">
              <p className="text-sm font-medium text-brand-heading">
                {tm('masse')}
              </p>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <Label>{tm('baujahr')}</Label>
                  <Input
                    inputMode="numeric"
                    value={form.baujahr}
                    onChange={(e) => setForm({ ...form, baujahr: e.target.value })}
                    placeholder={tm('baujahrPlaceholder')}
                  />
                </div>
                <div>
                  <Label>{tm('laengeAufbau')}</Label>
                  <Input
                    inputMode="decimal"
                    {...feld('laenge')}
                    value={form.laengeM}
                    onChange={(e) => setForm({ ...form, laengeM: e.target.value })}
                    placeholder={tm('laengePlaceholder')}
                  />
                  <FeldFehler {...meldung('laenge')} />
                </div>
                <div>
                  <Label>{tm('breite')}</Label>
                  <Input
                    inputMode="decimal"
                    {...feld('breite')}
                    value={form.breiteM}
                    onChange={(e) => setForm({ ...form, breiteM: e.target.value })}
                    placeholder={tm('breitePlaceholder')}
                  />
                  <FeldFehler {...meldung('breite')} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                {tm.rich('masseHint', { strong: (chunks) => <strong>{chunks}</strong> })}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={katalogLoading || katalogNetLoading}
                  onClick={() => void applyKatalogLookup()}
                >
                  {tm('katalogSuggest')}
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={katalogLoading || katalogNetLoading}
                  onClick={() => void refreshKatalogFromNet()}
                >
                  {katalogNetLoading ? tm('netSearching') : tm('netRefresh')}
                </Button>
              </div>
              {katalogHint && (
                <p className="text-xs text-muted-foreground whitespace-pre-wrap">{katalogHint}</p>
              )}

              {(existingPickUrl || imageCandidates.length > 0) && (
                <div className="rounded-md border border-border bg-muted/30 p-3 space-y-3">
                  <p className="text-sm font-medium">{tm('grundrissPick')}</p>
                  <p className="text-xs text-muted-foreground">
                    {tm('grundrissPickHint')}
                  </p>
                  <RadioGroup
                    value={imagePickSelection ?? undefined}
                    onValueChange={setImagePickSelection}
                    className="gap-3"
                  >
                    {existingPickUrl && (
                      <div className="space-y-2 rounded-md border border-border bg-background p-2">
                        <p className="text-xs text-muted-foreground">{tm('currentImage')}</p>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={existingPickUrl}
                          alt={tm('currentImageAlt')}
                          className="max-h-36 w-auto max-w-full object-contain mx-auto"
                        />
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <RadioGroupItem value="keep" />
                          {tm('keepImage')}
                        </label>
                        <label className="flex items-center gap-2 text-sm cursor-pointer">
                          <RadioGroupItem value="reprocess" />
                          {tm('reprocessImage')}
                        </label>
                      </div>
                    )}
                    {imageCandidates.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {imageCandidates.map((c) => {
                          const value = `url:${c.url}`
                          const previewSrc = `/api/transport-vehicles/katalog-image-proxy?url=${encodeURIComponent(c.url)}`
                          return (
                            <label
                              key={c.url}
                              onClick={() => setImagePickSelection(value)}
                              className={cn(
                                'flex flex-col gap-1 rounded-md border p-1.5 cursor-pointer transition-colors',
                                imagePickSelection === value
                                  ? 'border-primary bg-primary/5'
                                  : 'border-border bg-background hover:border-primary/40'
                              )}
                            >
                              <div className="flex items-center gap-1.5 px-0.5">
                                <RadioGroupItem value={value} />
                                <span className="text-[10px] text-muted-foreground line-clamp-2 leading-tight">
                                  {c.hint}
                                </span>
                              </div>
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={previewSrc}
                                alt={tm('candidateAlt')}
                                className="h-24 w-full object-contain bg-muted/40 rounded"
                                loading="lazy"
                              />
                            </label>
                          )
                        })}
                      </div>
                    )}
                    {existingPickUrl && (
                      <label className="flex items-center gap-2 text-sm cursor-pointer text-destructive">
                        <RadioGroupItem value="clear" />
                        {tm('clearImage')}
                      </label>
                    )}
                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                      <RadioGroupItem value="skip" />
                      {tm('skipImage')}
                    </label>
                  </RadioGroup>
                  {imageCandidates.length === 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">
                      {tm('noCandidates')}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      disabled={!imagePickSelection || imageApplyLoading || !katalogId}
                      onClick={() => void applySelectedGrundrissImage()}
                    >
                      {imageApplyLoading
                        ? tm('processing')
                        : imagePickSelection === 'clear'
                          ? tm('deleteImage')
                          : imagePickSelection === 'skip'
                            ? tc('close')
                            : tm('applyImage')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={imageApplyLoading}
                      onClick={() => clearImagePicker()}
                    >
                      {tm('closePicker')}
                    </Button>
                  </div>
                </div>
              )}

              {katalogImageUrl && !existingPickUrl && imageCandidates.length === 0 && (
                <div className="rounded-md border border-border bg-muted/40 p-2 space-y-2">
                  <p className="text-xs text-muted-foreground mb-1">{tm('grundrissImage')}</p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={katalogImageUrl}
                    alt={tm('grundrissAlt')}
                    className="max-h-48 w-auto max-w-full object-contain mx-auto"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void openExistingImageAdjust()}
                    >
                      {tm('adjustImage')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!katalogId || imageApplyLoading}
                      onClick={() => {
                        setExistingPickUrl(katalogImageUrl)
                        setImageCandidates([])
                        setImagePickSelection('clear')
                      }}
                    >
                      {tm('deleteImage')}
                    </Button>
                  </div>
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {tm('netHint')}
              </p>
            </div>
          )}

          {anbauMode ? (
            <>
              <div>
                <Label>{tm('eigengewicht')}</Label>
                <WeightInput
                  {...feld('eigengewicht')}
                  value={form.eigengewicht}
                  onChange={(_, parsed) =>
                    setForm({ ...form, eigengewicht: parsed != null ? String(parsed) : '' })
                  }
                  placeholder={tm('placeholderExample', { value: '18' })}
                />
                <FeldFehler {...meldung('eigengewicht')} />
              </div>
              <div>
                <Label>{tm('traglast')}</Label>
                <WeightInput
                  {...feld('traglast')}
                  value={form.maxTraglast}
                  onChange={(_, parsed) =>
                    setForm({ ...form, maxTraglast: parsed != null ? String(parsed) : '' })
                  }
                  placeholder={tm('placeholderExample', { value: '50' })}
                />
                <FeldFehler {...meldung('traglast')} />
                <p className="text-xs text-muted-foreground mt-1">
                  {tm('traglastHint')}
                </p>
              </div>
              <div>
                <Label>{tm('traeger')}</Label>
                <Select
                  value={form.traegerTransportId || '__none__'}
                  onValueChange={(v) => {
                    const tid = v === '__none__' ? '' : v
                    const traeger = tid ? vehicles.find((x) => x.id === tid) : null
                    setForm((prev) => ({
                      ...prev,
                      traegerTransportId: tid,
                      gruppeId: traeger?.gruppe_id || prev.gruppeId || defaultGruppeId,
                    }))
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={tm('noTraeger')} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">{tm('noTraeger')}</SelectItem>
                    {traegerOptions.map((v) => (
                      <SelectItem key={v.id} value={v.id}>
                        {v.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          ) : (
            <>
              <div>
                <Label>{tm('zulGesamt')}</Label>
                <WeightInput
                  {...feld('zulGesamt')}
                  value={form.zulGesamtgewicht}
                  onChange={(_, parsed) =>
                    setForm({ ...form, zulGesamtgewicht: parsed != null ? String(parsed) : '' })
                  }
                  placeholder={tm('placeholderExample', { value: '2000' })}
                />
                <FeldFehler {...meldung('zulGesamt')} />
              </div>
              <div>
                <Label>{tm('eigengewicht')}</Label>
                <WeightInput
                  {...feld('eigengewicht')}
                  value={form.eigengewicht}
                  onChange={(_, parsed) =>
                    setForm({ ...form, eigengewicht: parsed != null ? String(parsed) : '' })
                  }
                  placeholder={tm('placeholderExample', { value: '1475' })}
                />
                <FeldFehler {...meldung('eigengewicht')} />
                <p className="text-xs text-muted-foreground mt-1">
                  {tm('nutzlastHint')}
                </p>
              </div>
              {showStuetzlast && (
                <div>
                  <Label>{tm('stuetzlast')}</Label>
                  <WeightInput
                    value={form.maxStuetzlast}
                    onChange={(_, parsed) =>
                      setForm({ ...form, maxStuetzlast: parsed != null ? String(parsed) : '' })
                    }
                    placeholder={tm('placeholderExample', { value: '100' })}
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    {tm('stuetzlastHint')}
                  </p>
                </div>
              )}
            </>
          )}

          <Collapsible open={aktivDatesExpanded} onOpenChange={setAktivDatesExpanded}>
            <div className="rounded-lg border overflow-hidden">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-muted/40 transition-colors"
                >
                  <div className="flex items-center gap-2">
                    {aktivDatesExpanded ? (
                      <ChevronDown className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-muted-foreground" />
                    )}
                    <span className="text-sm font-medium">{tm('status')}</span>
                    <span
                      className={cn(
                        'inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                        formIsActive
                          ? 'bg-primary/10 text-brand-heading'
                          : 'bg-muted text-muted-foreground'
                      )}
                    >
                      {formIsActive ? tc('active') : tm('inactive')}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {aktivDatesExpanded ? tm('hidePeriod') : tm('editPeriod')}
                  </span>
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="space-y-3 border-t bg-muted/20 px-3 py-3">
                  <p className="text-xs font-medium text-muted-foreground">{tm('period')}</p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label>{tm('activeFrom')}</Label>
                        {form.aktivVon ? (
                          <button
                            type="button"
                            className="text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                            onClick={() => setForm((prev) => ({ ...prev, aktivVon: '' }))}
                          >
                            {tm('clear')}
                          </button>
                        ) : null}
                      </div>
                      <CalendarDatePicker
                        value={form.aktivVon}
                        onChange={(ymd) => setForm((prev) => ({ ...prev, aktivVon: ymd }))}
                        placeholder={tc('optional')}
                        dialogTitle={tm('activeFrom')}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label>{tm('activeUntil')}</Label>
                        {form.aktivBis ? (
                          <button
                            type="button"
                            className="text-[11px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
                            onClick={() => setForm((prev) => ({ ...prev, aktivBis: '' }))}
                          >
                            {tm('clear')}
                          </button>
                        ) : null}
                      </div>
                      <CalendarDatePicker
                        value={form.aktivBis}
                        onChange={(ymd) => setForm((prev) => ({ ...prev, aktivBis: ymd }))}
                        placeholder={tc('optional')}
                        dialogTitle={tm('activeUntil')}
                      />
                    </div>
                  </div>
                </div>
              </CollapsibleContent>
            </div>
          </Collapsible>

          {editingVehicle && !replaceVehicle && zugfaehigMode && (
            <div className="space-y-2">
              <Label>{tm('personWeights')}</Label>
              <p className="text-xs text-muted-foreground">{tm('personWeightsHint')}</p>
              <div className="space-y-2 border rounded-lg p-3">
                {visiblePersonen.length === 0 ? (
                  <p className="text-sm text-muted-foreground italic">
                    {tm('noPersons')}
                  </p>
                ) : (
                  visiblePersonen.map((m) => (
                    <div key={m.id} className="flex gap-2 items-center">
                      <span className="flex-1 text-sm">
                        {m.name}
                        {form.gruppeId && m.gruppe_id !== form.gruppeId && (
                          <span className="text-muted-foreground/70 text-xs ml-1">
                            {tm('otherHouseholdSuffix', {
                              name: m.gruppe_name ?? tm('otherHousehold'),
                            })}
                          </span>
                        )}
                      </span>
                      <WeightInput
                        value={personWeights[m.id] ?? ''}
                        onChange={(_, parsed) =>
                          setPersonWeights((prev) => ({
                            ...prev,
                            [m.id]: parsed != null ? String(parsed) : '',
                          }))
                        }
                        className="w-28"
                        placeholder={tm('kg')}
                      />
                    </div>
                  ))
                )}
                {anderePersonen.length > 0 && !showWeiterePersonen && (
                  <button
                    type="button"
                    className="text-[11px] text-muted-foreground/60 hover:text-muted-foreground underline-offset-2 hover:underline pt-1"
                    onClick={() => setShowWeiterePersonen(true)}
                  >
                    {tm('showMorePersons')}
                  </button>
                )}
                {showWeiterePersonen && anderePersonen.length > 0 && (
                  <button
                    type="button"
                    className="text-[11px] text-muted-foreground/60 hover:text-muted-foreground underline-offset-2 hover:underline pt-1"
                    onClick={() => setShowWeiterePersonen(false)}
                  >
                    {tm('hideMorePersons')}
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>{tm('extraWeights')}</Label>
              <Button type="button" variant="outline" size="sm" onClick={addManuellEntry}>
                <Plus className="h-4 w-4 mr-1" />
                {tm('add_')}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {tm('extraWeightsHint')}
            </p>
            {manuellEntries.length === 0 ? (
              <p className="text-sm text-muted-foreground italic py-2">{tm('noManual')}</p>
            ) : (
              <div className="space-y-2 border rounded-lg p-3">
                {manuellEntries.map((entry, idx) => (
                  <div key={entry.id || idx} className="flex gap-2 items-center">
                    <Input
                      value={entry.titel}
                      onChange={(e) => updateManuellEntry(idx, 'titel', e.target.value)}
                      placeholder={tm('manualPlaceholder')}
                      className="flex-1"
                    />
                    <WeightInput
                      value={String(entry.gewicht)}
                      onChange={(_, parsed) => updateManuellEntry(idx, 'gewicht', parsed ?? 0)}
                      className="w-28"
                    />
                    <Button aria-label={tm('removeEntry')}
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="shrink-0 text-destructive"
                      onClick={() => deleteManuellEntry(idx)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {editingVehicle && !replaceVehicle && (
            <Collapsible open={festInstalliertExpanded} onOpenChange={setFestInstalliertExpanded}>
              <CollapsibleTrigger className="flex items-center gap-2 text-sm font-medium">
                {festInstalliertExpanded ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
                {tm('fixedEquipment', { count: festgewichtEquipment.length })}
              </CollapsibleTrigger>
              <CollapsibleContent>
                <div className="mt-2 border rounded-lg p-3 space-y-2 max-h-40 overflow-y-auto">
                  {festgewichtEquipment.length === 0 ? (
                    <p className="text-sm text-muted-foreground italic">
                      {tm('noFixedEquipment')}
                    </p>
                  ) : (
                    festgewichtEquipment.map((eq) => (
                      <div
                        key={eq.id}
                        className="flex justify-between text-sm py-1 border-b border-muted last:border-0"
                      >
                        <span>
                          {eq.was}
                          {eq.standard_anzahl > 1 && (
                            <span className="text-muted-foreground">
                              {tm('times', { count: eq.standard_anzahl })}
                            </span>
                          )}
                        </span>
                        <span className="text-muted-foreground">
                          {tc('weightKg', {
                            weight: formatWeightForDisplay(eq.gesamtgewicht ?? eq.einzelgewicht),
                          })}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </CollapsibleContent>
            </Collapsible>
          )}

          <Button
            onClick={
              replaceVehicle ? handleReplace : editingVehicle ? handleUpdate : handleCreate
            }
            disabled={isLoading}
            className="w-full"
          >
            {isLoading
              ? tc('savingProgress')
              : replaceVehicle
                ? tm('replace')
                : editingVehicle
                  ? tc('updateSubmit')
                  : tc('createSubmit')}
          </Button>
        </div>
      </ResponsiveModal>

      <ResponsiveModal
        open={!!deleteVehicleId}
        onOpenChange={(open) => {
          if (!open) setDeleteVehicleId(null)
        }}
        title={tm('removeTitle')}
        description={tm('removeDescription', { name: deleteVehicleName })}
      >
        <div className="space-y-4 pt-1">
          {deleteUsageLoading ? (
            <p className="text-sm text-muted-foreground">{tm('usageChecking')}</p>
          ) : (
            <RadioGroup
              value={deleteMode}
              onValueChange={(v) => setDeleteMode(v as 'inactivate' | 'delete')}
              className="gap-3"
            >
              <label
                className={cn(
                  'flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors',
                  deleteMode === 'inactivate' ? 'border-primary bg-primary/5' : 'border-border'
                )}
              >
                <RadioGroupItem value="inactivate" className="mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{tm('inactivate')}</p>
                  <p className="text-xs text-muted-foreground">
                    {tm('inactivateHint')}
                    {deleteInUse === true ? tm('inactivateRecommended') : ''}
                  </p>
                </div>
              </label>
              <label
                className={cn(
                  'flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors',
                  deleteMode === 'delete' ? 'border-destructive/50 bg-destructive/5' : 'border-border'
                )}
              >
                <RadioGroupItem value="delete" className="mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">{tm('deleteForever')}</p>
                  <p className="text-xs text-muted-foreground">
                    {tm('deleteHint')}
                    {deleteInUse === false ? tm('deleteRecommended') : ''}
                  </p>
                </div>
              </label>
            </RadioGroup>
          )}
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
            <Button
              variant="outline"
              onClick={() => setDeleteVehicleId(null)}
              disabled={isLoading}
              className="w-full sm:w-auto"
            >
              {tc('cancel')}
            </Button>
            <Button
              variant={deleteMode === 'delete' ? 'destructive' : 'default'}
              onClick={() => void executeDeleteOrInactivate()}
              disabled={isLoading || deleteUsageLoading}
              className="w-full sm:w-auto"
            >
              {isLoading
                ? deleteMode === 'inactivate'
                  ? tm('inactivating')
                  : tc('deleting')
                : deleteMode === 'inactivate'
                  ? tm('inactivate')
                  : tc('delete')}
            </Button>
          </div>
        </div>
      </ResponsiveModal>
    </div>
  )
}
