import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  beobachteErfolg,
  entferneRueckgaengig,
  kuerzeFuerMeldung,
  leseErfolg,
  meldeErfolg,
  schliesseErfolg,
} from '@/lib/meldung'

describe('meldeErfolg', () => {
  beforeEach(() => schliesseErfolg())

  it('zeigt nur die neueste Bestätigung und zählt auch gleiche Texte neu', () => {
    meldeErfolg('Gespeichert')
    const erste = leseErfolg()
    meldeErfolg('Gespeichert')
    expect(leseErfolg()?.id).not.toBe(erste?.id)
    // Das Ende der alten Meldung schließt die neue nicht
    schliesseErfolg(erste?.id)
    expect(leseErfolg()?.text).toBe('Gespeichert')
  })

  it('behält die Bestätigung beim Seitenwechsel, nimmt aber „Rückgängig“ weg', () => {
    meldeErfolg('Eintrag gelöscht', { symbol: 'geloescht', onUndo: () => undefined })
    const { id } = leseErfolg()!
    entferneRueckgaengig()
    expect(leseErfolg()).toMatchObject({ id, text: 'Eintrag gelöscht', onUndo: undefined })
  })

  it('benachrichtigt nur bei Änderungen', () => {
    const h = vi.fn()
    const ab = beobachteErfolg(h)
    schliesseErfolg()
    entferneRueckgaengig()
    expect(h).not.toHaveBeenCalled()
    meldeErfolg('Gespeichert')
    expect(h).toHaveBeenCalledTimes(1)
    ab()
    schliesseErfolg()
    expect(h).toHaveBeenCalledTimes(1)
  })
})

it('kürzt lange Namen', () => {
  expect(kuerzeFuerMeldung('  Zelt ')).toBe('Zelt')
  expect(kuerzeFuerMeldung('x'.repeat(80))).toBe(`${'x'.repeat(72)}…`)
})
