'use client'

/** Abschnitt je Fahrzeugtyp in der Transportmittel-Verwaltung (#245). */
import type { TransportVehicleWithFestgewicht } from '@/lib/db/transport'
import {
  TransportVehicle,
} from '@/lib/db/types'
import { cn } from '@/lib/utils'
import { TransportmittelRow } from '@/components/transportmittel/transportmittel-row'

export function VehicleSection({
  title,
  vehicles,
  onEdit,
  onDelete,
  onReplace,
  onWartung,
  wartungCountByTransportId,
  canManageWartung,
  showHaushalt,
  isOtherHaushalt = false,
  titleClassName,
}: {
  title: string
  vehicles: (TransportVehicleWithFestgewicht | TransportVehicle)[]
  onEdit: (v: TransportVehicle) => void
  onDelete: (id: string) => void
  onReplace: (v: TransportVehicle) => void
  onWartung: (v: TransportVehicle) => void
  wartungCountByTransportId: Map<string, number>
  canManageWartung: boolean
  showHaushalt?: boolean
  isOtherHaushalt?: boolean
  titleClassName?: string
}) {
  if (vehicles.length === 0) return null
  return (
    <div className="space-y-2">
      <h3
        className={cn(
          'text-sm font-semibold tracking-tight pt-1',
          titleClassName ?? (isOtherHaushalt ? 'text-muted-foreground' : 'text-brand-heading')
        )}
      >
        {title}
      </h3>
      <div className="space-y-2">
        {vehicles.map((vehicle) => (
          <TransportmittelRow
            key={vehicle.id}
            vehicle={vehicle}
            onEdit={onEdit}
            onDelete={onDelete}
            onReplace={onReplace}
            onWartung={onWartung}
            wartungCount={wartungCountByTransportId.get(vehicle.id) ?? 0}
            canManageWartung={canManageWartung}
            showHaushalt={showHaushalt}
            isOtherHaushalt={isOtherHaushalt}
          />
        ))}
      </div>
    </div>
  )
}

