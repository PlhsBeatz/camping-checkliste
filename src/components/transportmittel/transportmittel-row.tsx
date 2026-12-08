'use client'

/** Zeile eines Transportmittels in der Verwaltung (#245). */
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Trash2, MoreVertical, Pencil, Wrench, RefreshCw } from 'lucide-react'
import type { TransportVehicleWithFestgewicht } from '@/lib/db/transport'
import {
  TransportVehicle,
} from '@/lib/db/types'
import { cn, formatWeightForDisplay } from '@/lib/utils'
import {
  TransportIcon,
} from '@/lib/transport-icons'
import {
  FAHRZEUGTYP_LABELS,
  isAnbau,
  isFahrzeugtyp,
  isTransportActiveOn,
} from '@/lib/transport-types'
import { todayInAppTimezone } from '@/lib/app-timezone'


export function TransportmittelRow({
  vehicle,
  onEdit,
  onDelete,
  onReplace,
  onWartung,
  wartungCount,
  canManageWartung,
  showHaushalt,
  isOtherHaushalt = false,
}: {
  vehicle: TransportVehicleWithFestgewicht | TransportVehicle
  onEdit: (v: TransportVehicle) => void
  onDelete: (id: string) => void
  onReplace: (v: TransportVehicle) => void
  onWartung: (v: TransportVehicle) => void
  wartungCount: number
  canManageWartung: boolean
  showHaushalt?: boolean
  /** Visuell zurückgenommen – nicht Standard-Haushalt */
  isOtherHaushalt?: boolean
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const tm = useTranslations('transportmittel')
  const tc = useTranslations('common')
  const typ = isFahrzeugtyp(vehicle.fahrzeugtyp) ? vehicle.fahrzeugtyp : 'auto'
  const nutzlast = isAnbau(typ)
    ? vehicle.max_traglast ?? vehicle.zul_gesamtgewicht - vehicle.eigengewicht
    : vehicle.zul_gesamtgewicht - vehicle.eigengewicht
  const festgewichtTotal = 'festgewichtTotal' in vehicle ? vehicle.festgewichtTotal : 0
  const isActive = isTransportActiveOn(vehicle, todayInAppTimezone())
  return (
    <div
      className={cn(
        'flex items-center justify-between p-3 border rounded-lg',
        isOtherHaushalt
          ? 'border-dashed bg-muted/40 text-muted-foreground hover:bg-muted/55'
          : 'bg-card hover:bg-muted/50',
        !isActive && 'opacity-70'
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        <div
          className={cn(
            'h-10 w-10 rounded-lg flex items-center justify-center flex-shrink-0',
            isOtherHaushalt ? 'bg-muted' : 'bg-primary/10'
          )}
        >
          <TransportIcon
            icon={vehicle.icon}
            name={vehicle.name}
            className={cn(
              '[&_svg]:h-5 [&_svg]:w-5',
              isOtherHaushalt ? 'text-muted-foreground' : 'text-brand-heading'
            )}
          />
        </div>
        <div className="min-w-0">
          <p
            className={cn(
              'font-medium flex flex-wrap items-center gap-2',
              isOtherHaushalt && 'text-foreground/80'
            )}
          >
            {vehicle.name}
            <span className="text-xs font-normal text-muted-foreground">
              {FAHRZEUGTYP_LABELS[typ]}
            </span>
            {showHaushalt && vehicle.gruppe_name ? (
              <span
                className={cn(
                  'inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                  isOtherHaushalt
                    ? 'border border-muted-foreground/35 bg-background/80 text-muted-foreground'
                    : 'bg-primary/10 text-brand-heading'
                )}
              >
                {vehicle.gruppe_name}
              </span>
            ) : null}
            <span
              className={cn(
                'inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium',
                isActive
                  ? isOtherHaushalt
                    ? 'bg-muted text-muted-foreground'
                    : 'bg-primary/10 text-brand-heading'
                  : 'bg-muted text-muted-foreground'
              )}
            >
              {isActive ? tc('active') : tc('inactive')}
            </span>
          </p>
          <p className="text-xs text-muted-foreground">
            {isAnbau(typ) ? (
              tm('row.anbauWeights', {
                eigen: formatWeightForDisplay(vehicle.eigengewicht),
                traglast: formatWeightForDisplay(nutzlast),
              })
            ) : (
              tm('row.weights', {
                zul: formatWeightForDisplay(vehicle.zul_gesamtgewicht),
                eigen: formatWeightForDisplay(vehicle.eigengewicht),
                nutzlast: formatWeightForDisplay(nutzlast),
              })
            )}
            {festgewichtTotal > 0 && (
              tm('row.fixed', { weight: formatWeightForDisplay(festgewichtTotal) })
            )}
          </p>
        </div>
      </div>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button aria-label={tc('moreActions')} variant="ghost" size="sm" className="h-8 w-8 p-0">
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setMenuOpen(false)
              onEdit(vehicle)
            }}
          >
            <Pencil className="h-4 w-4 mr-2" />
            {tc('edit')}
          </DropdownMenuItem>
          {!isAnbau(typ) && (
            <DropdownMenuItem
              onSelect={() => {
                setMenuOpen(false)
                onReplace(vehicle)
              }}
            >
              <RefreshCw className="h-4 w-4 mr-2" />
              {tm('replace')}
            </DropdownMenuItem>
          )}
          {canManageWartung && (
            <DropdownMenuItem
              onSelect={() => {
                setMenuOpen(false)
                onWartung(vehicle)
              }}
            >
              <Wrench className="h-4 w-4 mr-2" />
              {wartungCount > 0 ? tm('row.showWartung') : tm('row.addWartung')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => {
              setMenuOpen(false)
              onDelete(vehicle.id)
            }}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {tc('delete')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

