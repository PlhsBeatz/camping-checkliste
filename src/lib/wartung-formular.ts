/** Eingaben im Termin-Formular und ihre Übersetzung in die Felder der API */
import type { Faelligkeit } from '@/lib/db/wartung'
import type {
  FaelligkeitIntervallEinheit,
  FaelligkeitIntervallRhythmus,
  FaelligkeitKategorie,
  FaelligkeitTyp,
} from '@/lib/faelligkeit-status'
import { letzteAusNaechstem, naechsterTermin } from '@/lib/wartung-termin'
import type { TerminVorgabe } from '@/lib/wartung-vorschlaege'

export interface TerminFormular {
  name: string
  kategorie: FaelligkeitKategorie
  typ: FaelligkeitTyp
  equipment_id: string | null
  transport_id: string | null
  wert: string
  einheit: FaelligkeitIntervallEinheit
  rhythmus: FaelligkeitIntervallRhythmus
  /** Wiederkehrendes: bekannt ist, wann es zuletzt war oder wann es das nächste Mal dran ist */
  angabe: 'zuletzt' | 'naechster'
  zuletzt: string
  naechster: string
  bezug: string
  gueltig_bis: string
  /** Altert: Ablaufdatum statt Haltbarkeit ab Herstellung */
  mit_ablauf: boolean
  warnung: number
  sicherheitsrelevant: boolean
  notizen: string
}

export const LEERES_FORMULAR: TerminFormular = {
  name: '',
  kategorie: 'sonstiges',
  typ: 'intervall',
  equipment_id: null,
  transport_id: null,
  wert: '2',
  einheit: 'jahre',
  rhythmus: 'taggenau',
  angabe: 'zuletzt',
  zuletzt: '',
  naechster: '',
  bezug: '',
  gueltig_bis: '',
  mit_ablauf: false,
  warnung: 30,
  sicherheitsrelevant: false,
  notizen: '',
}

export function formularAusVorgabe(vorgabe: TerminVorgabe): TerminFormular {
  return {
    ...LEERES_FORMULAR,
    kategorie: vorgabe.kategorie,
    typ: vorgabe.typ,
    wert: vorgabe.intervall_wert ? String(vorgabe.intervall_wert) : '',
    einheit: vorgabe.intervall_einheit ?? 'jahre',
    rhythmus: vorgabe.intervall_rhythmus,
    // Bis Monatsende gilt praktisch nur die Plakette – und darauf steht der nächste Termin
    angabe: vorgabe.intervall_rhythmus === 'monatsende' ? 'naechster' : 'zuletzt',
    mit_ablauf: vorgabe.typ === 'alter_anzeige' && !vorgabe.intervall_wert,
    warnung: vorgabe.warnung_tage_vorher,
    sicherheitsrelevant: vorgabe.sicherheitsrelevant,
  }
}

export function formularAusTermin(termin: Faelligkeit): TerminFormular {
  const gueltigBis = termin.gueltig_bis?.slice(0, 10) ?? ''
  const berechnet = naechsterTermin({ ...termin, gueltig_bis: null })
  return {
    name: termin.name,
    kategorie: termin.kategorie,
    typ: termin.typ,
    equipment_id: termin.equipment_id,
    transport_id: termin.transport_id,
    wert: termin.intervall_wert ? String(termin.intervall_wert) : '',
    einheit: termin.intervall_einheit ?? 'jahre',
    rhythmus: termin.intervall_rhythmus ?? 'taggenau',
    angabe: 'zuletzt',
    zuletzt: termin.letzte_erledigung_am?.slice(0, 10) ?? '',
    naechster: termin.naechste_faelligkeit?.slice(0, 10) ?? '',
    bezug: termin.bezug_datum?.slice(0, 10) ?? '',
    gueltig_bis: gueltigBis,
    // Der Server speichert auch das ausgerechnete Ende; ein eigenes Ablaufdatum weicht davon ab
    mit_ablauf: termin.typ === 'alter_anzeige' && gueltigBis !== '' && gueltigBis !== berechnet,
    warnung: termin.warnung_tage_vorher,
    sicherheitsrelevant: termin.sicherheitsrelevant,
    notizen: termin.notizen ?? '',
  }
}

/** Felder für die API und der Termin, der daraus wird */
export function terminAusFormular(form: TerminFormular) {
  const zahl = Number(form.wert)
  const wert = Number.isInteger(zahl) && zahl > 0 ? zahl : null
  const altert = form.typ === 'alter_anzeige'
  const mitAbstand = wert != null && (form.typ === 'intervall' || (altert && !form.mit_ablauf))
  const letzte =
    form.typ !== 'intervall'
      ? null
      : form.angabe === 'zuletzt'
        ? form.zuletzt || null
        : form.naechster && wert
          ? letzteAusNaechstem(form.naechster, form.einheit, wert)
          : null

  const daten = {
    name: form.name.trim(),
    kategorie: form.kategorie,
    typ: form.typ,
    equipment_id: form.equipment_id,
    transport_id: form.transport_id,
    bezug_datum: altert ? form.bezug || null : null,
    gueltig_bis: form.typ === 'festes_datum' || (altert && form.mit_ablauf) ? form.gueltig_bis || null : null,
    letzte_erledigung_am: letzte,
    intervall_einheit: mitAbstand ? form.einheit : null,
    intervall_wert: mitAbstand ? wert : null,
    intervall_rhythmus: form.typ === 'intervall' && form.einheit !== 'tage' ? form.rhythmus : ('taggenau' as const),
    warnung_tage_vorher: form.warnung,
    sicherheitsrelevant: form.sicherheitsrelevant,
    notizen: form.notizen.trim() || null,
  }
  return { daten, naechster: naechsterTermin(daten) }
}
