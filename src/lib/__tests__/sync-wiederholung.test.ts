import { describe, expect, it } from 'vitest'
import { naechsteSyncWiederholung, SYNC_WIEDERHOLUNG_MS } from '@/lib/sync-wiederholung'

describe('Sync-Wiederholung nach dem Wiederverbinden', () => {
  it('wachsende Abstände, dann keine weiteren automatischen Versuche', () => {
    const abstaende = SYNC_WIEDERHOLUNG_MS.map((_, i) => naechsteSyncWiederholung(i))
    expect(abstaende).toEqual([2_000, 5_000, 10_000, 20_000, 30_000])
    expect(naechsteSyncWiederholung(SYNC_WIEDERHOLUNG_MS.length)).toBeNull()
    expect(naechsteSyncWiederholung(-1)).toBeNull()
  })
})
