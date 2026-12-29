import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  erstelleSyncNachholer,
  NACHHOL_TAKT_MS,
  type NachladeErgebnis,
  type SyncNachholer,
} from '@/lib/packing-sync-nachholen'
import type { PackingSyncMessage, PackingSyncPatchOp } from '@/lib/packing-sync'

const haken = (id: string, gepackt = true): PackingSyncPatchOp => ({ op: 'item-gepackt', id, gepackt })
const patch = (...patches: PackingSyncPatchOp[]): PackingSyncMessage => ({ type: 'packing-patch', patches })
const geaendert: PackingSyncMessage = { type: 'packing-list-changed' }

describe('erstelleSyncNachholer (#554)', () => {
  const lage = { offline: false, beschaeftigt: false, sperreBis: 0, pauseBis: 0 }
  const wendePatchesAn = vi.fn<(p: PackingSyncPatchOp[]) => void>()
  const ladeNach = vi.fn<(istAktuell: () => boolean) => Promise<NachladeErgebnis>>()
  let n: SyncNachholer

  beforeEach(() => {
    vi.useFakeTimers()
    Object.assign(lage, { offline: false, beschaeftigt: false, sperreBis: 0, pauseBis: 0 })
    wendePatchesAn.mockReset()
    ladeNach.mockReset().mockResolvedValue('ok')
    n = erstelleSyncNachholer({
      istOffline: () => lage.offline,
      istBeschaeftigt: () => lage.beschaeftigt,
      sperreMs: () => lage.sperreBis - Date.now(),
      abrufPauseMs: () => lage.pauseBis - Date.now(),
      wendePatchesAn,
      ladeNach,
    })
  })
  afterEach(() => {
    n.beende()
    vi.useRealTimers()
  })

  const warte = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('wendet Patches sofort an, wenn nichts dagegen spricht', () => {
    n.melde(patch(haken('a')), Date.now())
    expect(wendePatchesAn).toHaveBeenCalledWith([haken('a')])
  })

  it('hält Patches während eigener Änderungen zurück und wendet sie danach ohne Abruf an', async () => {
    lage.beschaeftigt = true
    n.melde(patch(haken('fremd')), Date.now())
    await warte(2000)
    expect(wendePatchesAn).not.toHaveBeenCalled()
    lage.beschaeftigt = false
    await warte(3 * NACHHOL_TAKT_MS)
    expect(wendePatchesAn.mock.calls).toEqual([[[haken('fremd')]]])
    expect(ladeNach).not.toHaveBeenCalled()
  })

  it('wartet auf das letzte eigene Echo, damit der Haken nicht zurückspringt', async () => {
    lage.beschaeftigt = true
    n.melde(patch(haken('a', true)), Date.now())
    await warte(NACHHOL_TAKT_MS - 10)
    // Eigenes Abwählen ist gespeichert, sein Echo kommt wegen der Bündelung erst 300 ms später
    lage.beschaeftigt = false
    await warte(300)
    n.melde(patch(haken('a', false)), Date.now())
    await warte(3 * NACHHOL_TAKT_MS)
    expect(wendePatchesAn.mock.calls).toEqual([[[haken('a', true), haken('a', false)]]])
  })

  it('bündelt mehrere „Liste geändert“ zu einem Abruf nach Sperrzeit und Mindestabstand', async () => {
    lage.sperreBis = Date.now() + 3000
    lage.pauseBis = Date.now() + 6000
    for (let i = 0; i < 5; i++) {
      n.melde(geaendert, Date.now())
      await warte(300)
    }
    await warte(4000)
    expect(ladeNach).not.toHaveBeenCalled()
    await warte(2000)
    expect(ladeNach).toHaveBeenCalledTimes(1)
  })

  it('lässt Patches durch, während das Nachladen nur auf den Mindestabstand wartet', async () => {
    lage.pauseBis = Date.now() + 6000
    n.melde(geaendert, Date.now())
    await warte(1000)
    n.melde(patch(haken('a')), Date.now())
    expect(wendePatchesAn).toHaveBeenCalledTimes(1)
    await warte(6000)
    expect(ladeNach).toHaveBeenCalledTimes(1)
  })

  it('spart den Abruf, wenn ein später begonnener Abruf die Meldung schon abdeckt', async () => {
    const empfangen = Date.now()
    n.melde(geaendert, empfangen)
    n.abgerufen(empfangen + 1)
    await warte(10_000)
    expect(ladeNach).not.toHaveBeenCalled()
    // Umgekehrte Reihenfolge: Meldung kommt durch die Bündelung erst nach dem Abruf an
    n.melde(geaendert, empfangen)
    await warte(10_000)
    expect(ladeNach).not.toHaveBeenCalled()
  })

  it('wendet Patches, die während des Abrufs eintreffen, danach an', async () => {
    let fertig: (e: NachladeErgebnis) => void = () => {}
    ladeNach.mockReturnValueOnce(new Promise((r) => (fertig = r)))
    n.melde(geaendert, Date.now())
    await warte(NACHHOL_TAKT_MS)
    n.melde(patch(haken('a')), Date.now())
    expect(wendePatchesAn).not.toHaveBeenCalled()
    fertig('ok')
    await warte(NACHHOL_TAKT_MS)
    expect(wendePatchesAn).toHaveBeenCalledWith([haken('a')])
  })

  it('lädt nach verworfener Antwort erneut, bei Fehlern höchstens dreimal', async () => {
    ladeNach.mockResolvedValueOnce('veraltet')
    n.melde(geaendert, Date.now())
    await warte(5000)
    expect(ladeNach).toHaveBeenCalledTimes(2)
    ladeNach.mockReset().mockRejectedValue(new Error('Netz'))
    n.melde(geaendert, Date.now())
    await warte(120_000)
    expect(ladeNach).toHaveBeenCalledTimes(3)
  })

  it('wartet auf Outbox und Verbindung, bis er angestoßen wird', async () => {
    ladeNach.mockResolvedValueOnce('wartet')
    n.melde(geaendert, Date.now())
    await warte(20_000)
    expect(ladeNach).toHaveBeenCalledTimes(1)
    lage.offline = true
    n.anstossen()
    await warte(20_000)
    expect(ladeNach).toHaveBeenCalledTimes(1)
    lage.offline = false
    n.anstossen()
    await warte(NACHHOL_TAKT_MS)
    expect(ladeNach).toHaveBeenCalledTimes(2)
  })

  it('tut nach dem Beenden nichts mehr', async () => {
    n.melde(geaendert, Date.now())
    n.beende()
    await warte(20_000)
    expect(ladeNach).not.toHaveBeenCalled()
  })
})
