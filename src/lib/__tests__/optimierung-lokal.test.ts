import { describe, expect, it } from 'vitest'
import type { Optimierung, Vacation } from '@/lib/db/types'
import { optimierungEinsetzen, optimierungMitAenderung } from '@/lib/optimierung-lokal'

const jetzt = new Date('2026-05-10T10:00:00Z')
const urlaube = [{ id: 'u1', startdatum: '2026-07-20' }] as Vacation[]
const neu = (id: string, felder = {}, items: Optimierung[] = []) =>
  optimierungMitAenderung(items, null, id, { titel: id, ...felder }, urlaube, jetzt)

describe('optimierungMitAenderung', () => {
  it('legt einen vollständigen Eintrag hinter den vorhandenen an', () => {
    const erste = neu('a')
    const zweite = neu('b', { status: 'geplant', faelligkeit_modus: 'naechster_urlaub', links: ['https://x.test'] }, [erste])
    expect(zweite).toMatchObject({ id: 'b', reihenfolge: 1, prioritaet: 'mittel', faellig_am: '2026-07-13' })
    expect(zweite.links?.map((l) => l.url)).toEqual(['https://x.test'])
  })

  it('ändert nur gesendete Felder', () => {
    const vorher = { ...neu('a', { notiz: 'bleibt', links: ['https://x.test'] }), foto_count: 2 }
    const nachher = optimierungMitAenderung([vorher], vorher, 'a', { titel: 'Neu' }, urlaube, jetzt)
    expect(nachher).toMatchObject({ titel: 'Neu', notiz: 'bleibt', foto_count: 2, links: vorher.links })
  })

  it('verwirft wie der Server: Fälligkeit entfällt', () => {
    const vorher = neu('a', { status: 'geplant', faelligkeit_modus: 'saisonstart' })
    expect(vorher).toMatchObject({ faelligkeit_bezug_am: '2026-05-10', faellig_am: '2026-07-13' })
    const nachher = optimierungMitAenderung([vorher], vorher, 'a', { status: 'verworfen' }, urlaube, jetzt)
    expect(nachher).toMatchObject({ faelligkeit_modus: null, faelligkeit_bezug_am: null, faellig_am: null })
  })

  it('behält den Bezugstag für den Saisonstart', () => {
    const vorher = { ...neu('a', { status: 'geplant', faelligkeit_modus: 'saisonstart' }), faelligkeit_bezug_am: '2025-09-01' }
    const nachher = optimierungMitAenderung([vorher], vorher, 'a', { titel: 'Neu' }, urlaube, jetzt)
    expect(nachher).toMatchObject({ faelligkeit_bezug_am: '2025-09-01', faellig_am: '2026-07-13' })
  })
})

describe('optimierungEinsetzen', () => {
  it('ersetzt statt zu verdoppeln und sortiert wie der Server', () => {
    const a = neu('a')
    const b = neu('b', {}, [a])
    const liste = optimierungEinsetzen([a, b], { ...b, prioritaet: 'hoch' })
    expect(liste.map((o) => o.id)).toEqual(['b', 'a'])
  })
})
