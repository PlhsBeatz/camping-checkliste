import { describe, expect, it } from 'vitest'
import { R2_TRANSFER_PARALLEL, runPool } from '@/lib/data-backup/client-r2-transfer'

/** Datensicherung mit Bildern: nie mehr als wenige R2-Requests gleichzeitig (1102 auf dem Free Tier). */
describe('runPool (R2-Transfer der Datensicherung)', () => {
  async function maxGleichzeitig(anzahl: number, limit?: number) {
    let laufend = 0
    let maximum = 0
    const erledigt: number[] = []
    await runPool(
      Array.from({ length: anzahl }, (_, i) => i),
      async (i) => {
        laufend++
        maximum = Math.max(maximum, laufend)
        await new Promise((r) => setTimeout(r, 1))
        laufend--
        erledigt.push(i)
      },
      undefined,
      limit
    )
    return { maximum, erledigt }
  }

  it('hält die Standard-Obergrenze ein und erledigt alle Einträge', async () => {
    const { maximum, erledigt } = await maxGleichzeitig(30)
    expect(R2_TRANSFER_PARALLEL).toBeLessThanOrEqual(4)
    expect(maximum).toBe(R2_TRANSFER_PARALLEL)
    expect(erledigt.sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i))
  })

  it('startet nicht mehr Läufer als Einträge und mindestens einen', async () => {
    expect((await maxGleichzeitig(1, 4)).maximum).toBe(1)
    expect((await maxGleichzeitig(5, 0)).maximum).toBe(1)
    expect((await maxGleichzeitig(0)).erledigt).toEqual([])
  })
})
