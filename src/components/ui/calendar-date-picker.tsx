'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { format } from 'date-fns'
import { Calendar as CalendarIcon } from 'lucide-react'
import { Calendar } from '@/components/ui/calendar'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useIsSmallViewport } from '@/hooks/use-is-small-viewport'
import { dateFnsLocale } from '@/lib/i18n/format'

export interface CalendarDatePickerProps {
  value: string
  onChange: (ymd: string) => void
  placeholder?: string
  className?: string
  disabled?: boolean
  dialogTitle?: string
  /** Frühestes wählbares Datum (YYYY-MM-DD), inklusiv. */
  minDate?: string
  /** Spätestes wählbares Datum (YYYY-MM-DD), inklusiv. */
  maxDate?: string
  /** Kalender-Icon am Trigger (Default: an). */
  showIcon?: boolean
  size?: 'default' | 'sm'
  /** Anbindung an `useFeldFehler` (Pflichtangabe fehlt) */
  feld?: React.AriaAttributes
}

function parseYmdLocal(ymd: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim())
  if (!m) return undefined
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isNaN(d.getTime()) ? undefined : d
}

/** Einzeldatum – Popover (Desktop) / Dialog (Mobile), gemeinsame Kalender-Caption. */
export function CalendarDatePicker({
  value,
  onChange,
  placeholder: placeholderProp,
  className,
  disabled,
  dialogTitle: dialogTitleProp,
  minDate,
  maxDate,
  showIcon = true,
  size = 'default',
  feld,
}: CalendarDatePickerProps) {
  const tc = useTranslations('common')
  const placeholder = placeholderProp ?? tc('pickDate')
  const dialogTitle = dialogTitleProp ?? tc('pickDate')
  const isSmallViewport = useIsSmallViewport()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<Date | undefined>()

  const selected = value ? parseYmdLocal(value) : undefined
  const label = value
    ? format(parseYmdLocal(value) ?? new Date(value), 'EE, dd. MMM yyyy', { locale: dateFnsLocale() })
    : placeholder

  const min = minDate ? parseYmdLocal(minDate) : undefined
  const max = maxDate ? parseYmdLocal(maxDate) : undefined
  const disabledMatchers = [
    ...(min ? [{ before: min }] : []),
    ...(max ? [{ after: max }] : []),
  ]

  const confirm = () => {
    if (!draft) return
    onChange(format(draft, 'yyyy-MM-dd'))
    setOpen(false)
    setDraft(undefined)
  }

  const triggerClassName = cn(
    size === 'sm'
      ? 'h-8 w-auto px-3 justify-center font-medium'
      : 'w-full justify-start text-left font-normal',
    !value && 'text-muted-foreground',
    className
  )

  const triggerLabel = (
    <>
      {showIcon ? (
        <CalendarIcon
          className={cn('shrink-0', size === 'sm' ? 'mr-1 h-3.5 w-3.5' : 'mr-2 h-4 w-4')}
        />
      ) : null}
      {label}
    </>
  )

  const calendar = (
    <Calendar
      mode="single"
      className="p-2"
      selected={draft ?? selected}
      onSelect={(d) => setDraft(d)}
      defaultMonth={draft ?? selected ?? min ?? new Date()}
      locale={dateFnsLocale()}
      disabled={disabledMatchers.length > 0 ? disabledMatchers : undefined}
      fromDate={min}
      toDate={max}
    />
  )

  const okBar = (
    <div className="flex gap-2 p-3 pt-4 bg-muted/30">
      <Button
        type="button"
        size="sm"
        className="flex-1 bg-primary text-white hover:bg-primary/90 hover:text-white border-primary"
        disabled={!draft && !selected}
        onClick={() => {
          if (draft) confirm()
          else if (selected) {
            setOpen(false)
          }
        }}
      >
        OK
      </Button>
    </div>
  )

  if (isSmallViewport) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          size={size}
          {...feld}
          disabled={disabled}
          className={triggerClassName}
          onClick={() => {
            setDraft(selected)
            setOpen(true)
          }}
        >
          {triggerLabel}
        </Button>
        <Dialog
          open={open}
          onOpenChange={(isOpen) => {
            setOpen(isOpen)
            if (!isOpen) setDraft(undefined)
          }}
        >
          <DialogContent className="p-0 gap-0 w-[calc(100vw-2rem)] max-w-[420px] max-h-[90vh] overflow-hidden top-[6%] translate-y-0">
            <DialogHeader className="px-3 pt-2 pb-0">
              <DialogTitle>{dialogTitle}</DialogTitle>
            </DialogHeader>
            <div className="flex justify-center w-full px-2">{calendar}</div>
            {okBar}
          </DialogContent>
        </Dialog>
      </>
    )
  }

  return (
    <Popover
      open={open}
      onOpenChange={(isOpen) => {
        setOpen(isOpen)
        if (isOpen) setDraft(selected)
        else setDraft(undefined)
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={size}
          {...feld}
          disabled={disabled}
          className={triggerClassName}
        >
          {triggerLabel}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0 bg-card" align="start">
        {calendar}
        {okBar}
      </PopoverContent>
    </Popover>
  )
}
