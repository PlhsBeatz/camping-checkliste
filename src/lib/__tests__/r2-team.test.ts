import { describe, expect, it, vi } from 'vitest'
import {
  FremderR2SchluesselError,
  fremdesTeamPraefix,
  grundrissSchluesselZulaessig,
  istAltTeamSchluessel,
  r2KeyGehoertZumTeam,
  schluesselImTeam,
  teamBucket,
  teamR2Key,
  umzugsZiel,
} from '@/lib/r2-team'
import { buildCampingplatzFotoObjectKey } from '@/lib/campingplatz-foto-import'
import { buildOptimierungFotoObjectKey } from '@/lib/db/optimierungen'

/** Team-Präfix im Bucket CAMPING_PHOTOS (#407) */
describe('Team-Schlüssel', () => {
  it('baut m/<team>/<pfad> und lehnt ungültige Team-IDs ab', () => {
    expect(teamR2Key('mandant_bestand', 'cp/x/y.webp')).toBe('m/mandant_bestand/cp/x/y.webp')
    expect(teamR2Key('t1', '/opt/a.jpg')).toBe('m/t1/opt/a.jpg')
    expect(() => teamR2Key('../t2', 'cp/a')).toThrow()
    expect(() => teamR2Key('a/b', 'cp/a')).toThrow()
    expect(() => teamR2Key('t1', '')).toThrow()
  })

  it('Schlüssel-Erzeuger legen neue Dateien im Team-Bereich ab', () => {
    expect(buildCampingplatzFotoObjectKey('t1', 'p1', 'f1', 'image/webp')).toBe('m/t1/cp/p1/f1.webp')
    expect(buildOptimierungFotoObjectKey('t1', 'o1', 'f1', 'image/png')).toBe('m/t1/opt/o1/f1.png')
  })

  it('erkennt fremde Präfixe und lässt Altschlüssel nur auf ausdrücklichen Wunsch zu', () => {
    expect(fremdesTeamPraefix('m/t2/cp/a', 't1')).toBe(true)
    expect(fremdesTeamPraefix('m/t1/cp/a', 't1')).toBe(false)
    expect(fremdesTeamPraefix('cp/a', 't1')).toBe(false)
    // „m/t1x/…“ gehört nicht zu „t1“
    expect(r2KeyGehoertZumTeam('m/t1x/cp/a', 't1')).toBe(false)
    expect(r2KeyGehoertZumTeam('m/t1/cp/a', 't1', false)).toBe(true)
    expect(r2KeyGehoertZumTeam('cp/a', 't1', true)).toBe(true)
    // Vorgabe seit dem Umzug der Produktion (#407)
    expect(r2KeyGehoertZumTeam('cp/a', 't1')).toBe(false)
  })

  it('Altschlüssel nur mit Team-Präfixen – nie Plattformpfade (Sicherheitsreview #417)', () => {
    for (const k of ['cp/p/f.webp', 'opt/o/f.png', 'booking-eml/x.eml']) {
      expect(istAltTeamSchluessel(k)).toBe(true)
      expect(r2KeyGehoertZumTeam(k, 't1', true)).toBe(true)
    }
    for (const k of ['backups/d1/camping-backup-2027-01-01T02-30-00Z.json', 'wwk/k1/g.webp', 'd1-backups/x', 'cp/', 'irgendwas', 'cpx/a']) {
      expect(r2KeyGehoertZumTeam(k, 't1', true)).toBe(false)
    }
    expect(r2KeyGehoertZumTeam('m/t1/', 't1')).toBe(false)
  })

  it('Grundriss: Katalog-Bilder oder eigene Dateien', () => {
    expect(grundrissSchluesselZulaessig('wwk/k1/g.webp', 't1')).toBe(true)
    expect(grundrissSchluesselZulaessig('m/t1/x.webp', 't1')).toBe(true)
    expect(grundrissSchluesselZulaessig('m/t2/x.webp', 't1')).toBe(false)
    expect(grundrissSchluesselZulaessig('backups/d1/x.json', 't1')).toBe(false)
    expect(grundrissSchluesselZulaessig('wwk/', 't1')).toBe(false)
  })

  it('Schlüssel aus Sicherungen: nur Altschlüssel eines Teams werden umgestellt', () => {
    expect(schluesselImTeam('t1', 'cp/p/f.webp')).toBe('m/t1/cp/p/f.webp')
    for (const k of ['m/t1/cp/a', 'm/t2/cp/a', 'wwk/k1/g.webp', 'backups/d1/x.json']) {
      expect(schluesselImTeam('t1', k)).toBe(k)
    }
  })

  it('Umzugsziel hängt das Präfix nur einmal an', () => {
    expect(umzugsZiel('t1', 'booking-eml/x.eml')).toBe('m/t1/booking-eml/x.eml')
    expect(umzugsZiel('t1', 'm/t1/booking-eml/x.eml')).toBe('m/t1/booking-eml/x.eml')
  })
})

describe('teamBucket', () => {
  const roh = () => ({ get: vi.fn(async () => null), put: vi.fn(async () => null), delete: vi.fn(async () => undefined) })

  it('reicht eigene Schlüssel durch', async () => {
    const b = roh()
    const tb = teamBucket(b as never, 't1')
    await tb.get('m/t1/cp/a')
    await tb.put('m/t1/cp/a', new Uint8Array([1]))
    await tb.delete(['m/t1/cp/b', 'm/t1/cp/a'])
    expect(b.get).toHaveBeenCalledWith('m/t1/cp/a', undefined)
    expect(b.put).toHaveBeenCalledTimes(1)
    expect(b.delete).toHaveBeenCalledWith(['m/t1/cp/b', 'm/t1/cp/a'])
  })

  it('wirft bei Altschlüsseln ohne Team-Präfix (#407)', async () => {
    const b = roh()
    const tb = teamBucket(b as never, 't1')
    expect(() => tb.get('cp/alt')).toThrow(FremderR2SchluesselError)
    await expect(tb.delete('cp/alt')).rejects.toThrow(FremderR2SchluesselError)
    expect(b.get).not.toHaveBeenCalled()
    expect(b.delete).not.toHaveBeenCalled()
  })

  it('wirft bei Plattformdateien, ohne den Bucket anzufassen', async () => {
    const b = roh()
    const tb = teamBucket(b as never, 't1')
    expect(() => tb.get('backups/d1/x.json')).toThrow(FremderR2SchluesselError)
    expect(() => tb.put('wwk/k1/g.webp', new Uint8Array([1]))).toThrow(FremderR2SchluesselError)
    expect(b.get).not.toHaveBeenCalled()
    expect(b.put).not.toHaveBeenCalled()
  })

  it('wirft bei Schlüsseln eines anderen Teams, ohne den Bucket anzufassen', async () => {
    const b = roh()
    const tb = teamBucket(b as never, 't1')
    expect(() => tb.get('m/t2/cp/a')).toThrow(FremderR2SchluesselError)
    expect(() => tb.put('m/t2/cp/a', new Uint8Array([1]))).toThrow(FremderR2SchluesselError)
    await expect(tb.delete(['m/t1/a', 'm/t2/b'])).rejects.toThrow(FremderR2SchluesselError)
    expect(b.get).not.toHaveBeenCalled()
    expect(b.put).not.toHaveBeenCalled()
    expect(b.delete).not.toHaveBeenCalled()
  })
})
