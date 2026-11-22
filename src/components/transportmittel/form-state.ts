/** Formular-State des Transportmittel-Dialogs und Gruppierung der Liste (#245). */
import type { TransportVehicleWithFestgewicht } from '@/lib/db/transport'
import {
  TransportVehicle,
} from '@/lib/db/types'
import {
  type TransportIconKey,
} from '@/lib/transport-icons'
import {
  groupVehiclesByRole,
  type Fahrzeugtyp,
} from '@/lib/transport-types'

export type FormState = {
  name: string
  fahrzeugtyp: Fahrzeugtyp
  icon: TransportIconKey
  hersteller: string
  modell: string
  baujahr: string
  laengeM: string
  breiteM: string
  zulGesamtgewicht: string
  eigengewicht: string
  maxStuetzlast: string
  maxTraglast: string
  aktivVon: string
  aktivBis: string
  traegerTransportId: string
  gruppeId: string
  urlaubStandard: boolean
}

export const emptyForm = (defaultGruppeId = ''): FormState => ({
  name: '',
  fahrzeugtyp: 'auto',
  icon: 'car',
  hersteller: '',
  modell: '',
  baujahr: '',
  laengeM: '',
  breiteM: '',
  zulGesamtgewicht: '',
  eigengewicht: '',
  maxStuetzlast: '',
  maxTraglast: '',
  aktivVon: '',
  aktivBis: '',
  traegerTransportId: '',
  gruppeId: defaultGruppeId,
  urlaubStandard: false,
})

export function groupVehiclesByTyp(list: (TransportVehicleWithFestgewicht | TransportVehicle)[]) {
  return groupVehiclesByRole(list)
}

