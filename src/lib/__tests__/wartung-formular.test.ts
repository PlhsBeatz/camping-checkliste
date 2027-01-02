import { describe, expect, it } from 'vitest'
import type { Faelligkeit } from '@/lib/db/wartung'
import { formularAusTermin, formularAusVorgabe, LEERES_FORMULAR, terminAusFormular } from '@/lib/wartung-formular'
import { vorschlaegeFuer } from '@/lib/wartung-vorschlaege'

const vorgabe = (key: string) => vorschlaegeFuer({ id: 'w', name: 'Wohnwagen', fahrzeugtyp: 'wohnwagen' }).find((v) => v.key === key)!

describe('terminAusFormular', () => {
  it('TÜV: aus dem Monat auf der Plakette wird der nächste Termin', () => {
    const r = terminAusFormular({ ...formularAusVorgabe(vorgabe('tuev')), naechster: '2028-04-30' })
    expect(r.naechster).toBe('2028-04-30')
    expect(r.daten).toMatchObject({ letzte_erledigung_am: '2026-04-30', intervall_wert: 2, intervall_rhythmus: 'monatsende' })
  })

  it('Reifen: Haltbarkeit ab Herstellung oder eigenes Ablaufdatum', () => {
    const form = { ...formularAusVorgabe(vorgabe('reifen')), bezug: '2024-03-01' }
    expect(terminAusFormular(form).naechster).toBe('2030-03-01')
    const ablauf = terminAusFormular({ ...form, mit_ablauf: true, gueltig_bis: '2029-01-31' })
    expect(ablauf.naechster).toBe('2029-01-31')
    expect(ablauf.daten.intervall_wert).toBeNull()
  })

  it('ohne Datum oder Abstand gibt es keinen Termin', () => {
    expect(terminAusFormular(LEERES_FORMULAR).naechster).toBeNull()
    expect(terminAusFormular({ ...LEERES_FORMULAR, zuletzt: '2026-01-01', wert: '' }).naechster).toBeNull()
  })
})

describe('formularAusTermin', () => {
  const termin = {
    name: 'Reifen', kategorie: 'sicherheit', typ: 'alter_anzeige', bezug_datum: '2024-03-01', gueltig_bis: '2030-03-01',
    intervall_einheit: 'jahre', intervall_wert: 6, warnung_tage_vorher: 90,
  } as Faelligkeit

  it('unterscheidet ausgerechnetes Ende und eigenes Ablaufdatum', () => {
    expect(formularAusTermin(termin).mit_ablauf).toBe(false)
    expect(formularAusTermin({ ...termin, gueltig_bis: '2029-12-31' }).mit_ablauf).toBe(true)
  })

  it('bearbeitetes Herstelldatum verschiebt das Ende', () => {
    expect(terminAusFormular({ ...formularAusTermin(termin), bezug: '2025-03-01' }).naechster).toBe('2031-03-01')
  })
})
