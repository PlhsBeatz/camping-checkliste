'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { BulkEditField } from '@/components/bulk-edit-field'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { TransportVehicle } from '@/lib/db/types'
import type { BulkEditFieldDefaults, BulkEditBemerkungMode } from '@/lib/bulk-packing-profile'

export type BulkPackingPatch = {
  transport_id?: string | null
  bemerkung?: string | null
  anzahl?: number
}

interface BulkPackingEditModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  itemCount: number
  transportVehicles: TransportVehicle[]
  fieldDefaults?: BulkEditFieldDefaults
  bemerkungMode?: BulkEditBemerkungMode
  onConfirm: (patch: BulkPackingPatch) => void
}

export function BulkPackingEditModal({
  open,
  onOpenChange,
  itemCount,
  transportVehicles,
  fieldDefaults,
  bemerkungMode = 'normal',
  onConfirm,
}: BulkPackingEditModalProps) {
  const t = useTranslations('packliste.bulkEdit')
  const [changeTransport, setChangeTransport] = useState(false)
  const [transportId, setTransportId] = useState('')
  const [changeBemerkung, setChangeBemerkung] = useState(false)
  const [bemerkung, setBemerkung] = useState('')
  const [changeAnzahl, setChangeAnzahl] = useState(false)
  const [anzahl, setAnzahl] = useState('1')

  useEffect(() => {
    if (!open) return
    setChangeTransport(false)
    setChangeBemerkung(false)
    setChangeAnzahl(false)
    setTransportId(fieldDefaults?.transport_id ?? '')
    setBemerkung(fieldDefaults?.bemerkung ?? '')
    setAnzahl(
      fieldDefaults?.anzahl !== undefined ? String(fieldDefaults.anzahl) : '1'
    )
  }, [open, fieldDefaults])

  const showBemerkung = bemerkungMode !== 'hidden'

  const handleSubmit = () => {
    const patch: BulkPackingPatch = {}
    if (changeTransport) {
      if (!transportId) return
      patch.transport_id = transportId
    }
    if (changeBemerkung) {
      patch.bemerkung = bemerkung.trim() || null
    }
    if (changeAnzahl) {
      const n = parseInt(anzahl, 10)
      if (!Number.isFinite(n) || n < 1) return
      patch.anzahl = n
    }
    if (Object.keys(patch).length === 0) return
    onConfirm(patch)
  }

  const canSubmit =
    (changeTransport && !!transportId) ||
    changeBemerkung ||
    changeAnzahl

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={onOpenChange}
      title={t('title', { count: itemCount })}
      description={t('description')}
      contentClassName="sm:max-w-md"
    >
      <div className="space-y-4 pt-2">
        <BulkEditField
          label={t('changeTransport')}
          active={changeTransport}
          onActiveChange={setChangeTransport}
        >
          {changeTransport && (
            <Select
              value={transportId || undefined}
              onValueChange={(v) => setTransportId(v)}
            >
              <SelectTrigger>
                <SelectValue placeholder={t('noTransport')} />
              </SelectTrigger>
              <SelectContent>
                {transportVehicles.map((tv) => (
                  <SelectItem key={tv.id} value={tv.id}>
                    {tv.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </BulkEditField>

        {showBemerkung && (
        <BulkEditField
          label={t('changeBemerkung')}
          active={changeBemerkung}
          onActiveChange={setChangeBemerkung}
          hint={bemerkungMode === 'mixed' ? t('bemerkungMixed') : undefined}
        >
          {changeBemerkung && (
            <Input
              value={bemerkung}
              onChange={(e) => setBemerkung(e.target.value)}
              placeholder={t('bemerkungPlaceholder')}
            />
          )}
        </BulkEditField>
        )}

        <BulkEditField
          label={t('changeAnzahl')}
          active={changeAnzahl}
          onActiveChange={setChangeAnzahl}
        >
          {changeAnzahl && (
            <>
              <Input
                type="number"
                min={1}
                value={anzahl}
                onChange={(e) => setAnzahl(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t('anzahlHint')}
              </p>
            </>
          )}
        </BulkEditField>

        <Button
          type="button"
          className="w-full bg-primary hover:bg-primary/90 text-white"
          disabled={!canSubmit}
          onClick={handleSubmit}
        >
          {t('apply')}
        </Button>
      </div>
    </ResponsiveModal>
  )
}
