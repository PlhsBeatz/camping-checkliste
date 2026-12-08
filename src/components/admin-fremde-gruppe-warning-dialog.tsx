'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { suppressAdminForeignWarn } from '@/lib/pauschal-gruppen'

interface AdminFremdeGruppeWarningDialogProps {
  open: boolean
  gruppeName: string
  /** true = abhaken, false = Haken entfernen (nur ohne bulkAction) */
  markingAsPacked?: boolean
  bulkAction?: 'edit' | 'delete' | 'assign'
  vacationId: string | null
  onConfirm: () => void
  onCancel: () => void
}

export function AdminFremdeGruppeWarningDialog({
  open,
  gruppeName,
  markingAsPacked = true,
  bulkAction,
  vacationId,
  onConfirm,
  onCancel,
}: AdminFremdeGruppeWarningDialogProps) {
  const t = useTranslations('packliste.fremdeGruppe')
  const tc = useTranslations('common')
  const [dontAskAgain, setDontAskAgain] = useState(false)

  const action = bulkAction ?? (markingAsPacked ? 'pack' : 'unpack')
  const actionText = t(`question.${action}`)
  const confirmLabel = t(`confirm.${action}`)

  const handleConfirm = () => {
    if (dontAskAgain && vacationId) {
      suppressAdminForeignWarn(vacationId)
    }
    onConfirm()
  }

  return (
    <AlertDialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t.rich('description', {
              gruppe: gruppeName,
              action: actionText,
              strong: (chunks) => <strong>{chunks}</strong>,
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex items-center gap-2 py-2">
          <Checkbox
            id="dont-ask-foreign-gruppe"
            checked={dontAskAgain}
            onCheckedChange={(v) => setDontAskAgain(!!v)}
          />
          <Label htmlFor="dont-ask-foreign-gruppe" className="text-sm font-normal cursor-pointer">
            {t('dontAskAgain')}
          </Label>
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel}>{tc('cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={handleConfirm}>{confirmLabel}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
