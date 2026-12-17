/**
 * Durable Object für Echtzeit-Sync der Packliste.
 * Pro Urlaub (vacationId) eine DO-Instanz – WebSocket-Clients erhalten sofortige Updates
 * wenn Packlisten-Einträge geändert werden.
 *
 * Zusätzlich: Debounce für Integrations-Webhooks (Alarm nach Pack-Burst).
 */
/* eslint-disable @typescript-eslint/triple-slash-reference */
/// <reference path="../../cloudflare-workers.d.ts" />
import { DurableObject } from 'cloudflare:workers'
import { processIntegrationDebounced } from '@/lib/integration-events'
import {
  gueltigeSocketTeilnehmer,
  parseTeilnehmer,
  PACKING_SYNC_TEILNEHMER_HEADER,
  type PackingSyncTeilnehmer,
} from '@/lib/packing-sync-auth'

/** Trailing-Ruhe vor Webhook-Lauf; Max. Wartezeit ab erstem Event im Burst. */
const INTEGRATION_DEBOUNCE_MS = 10_000
const INTEGRATION_DEBOUNCE_MAX_MS = 30_000
/** Zugriff bestehender Verbindungen höchstens so oft neu prüfen (eine D1-Abfrage je Prüfung) */
const TEILNEHMER_PRUEFUNG_MS = 10_000
/** Close-Code, wenn der Zugriff weggefallen ist (Mitglied entfernt, Sitzung widerrufen, Team gesperrt) */
const CLOSE_KEIN_ZUGRIFF = 4403

type SocketSession = { id: string; teilnehmer?: PackingSyncTeilnehmer }

export type PackingSyncEnv = {
  DB?: D1Database
}

type IntegrationPending = {
  /** Team des Urlaubs (#407); fehlt nur bei Einträgen von vor der Team-Adressierung */
  mandantId?: string
  vacationId: string
  packedDelta: number
  firstAt: number
}

export class PackingSyncDO extends DurableObject<PackingSyncEnv> {
  private sessions: Map<WebSocket, SocketSession> = new Map()
  private letzteTeilnehmerPruefung = 0

  constructor(ctx: DurableObjectState, env: PackingSyncEnv) {
    super(ctx, env)

    // Bereits bestehende (hibernierende) WebSockets beim Aufwachen wiederherstellen
    this.ctx.getWebSockets().forEach((ws) => {
      const attachment = ws.deserializeAttachment() as SocketSession | null
      if (attachment?.id) {
        this.sessions.set(ws, { id: attachment.id, teilnehmer: attachment.teilnehmer })
      }
    })

    // Ping/Pong auf Protokoll-Ebene, ohne das DO zu wecken
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('ping', 'pong')
    )
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)

    // Interne Anfrage von API: Broadcast an alle verbundenen Clients
    if (url.pathname === '/internal/broadcast' && request.method === 'POST') {
      let message: object = { type: 'packing-list-changed' }
      try {
        const parsed = (await request.json()) as unknown
        if (parsed && typeof parsed === 'object' && 'type' in parsed) {
          message = parsed as object
        }
      } catch {
        // leerer Body → Full-Reload-Signal
      }
      await this.broadcastToAll(message)
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // Integrations-Deltas bündeln (Webhook-Debounce)
    if (url.pathname === '/internal/schedule-integration' && request.method === 'POST') {
      try {
        const body = (await request.json()) as {
          mandantId?: string
          vacationId?: string
          packedDelta?: number
        }
        if (!body.mandantId || !body.vacationId || body.packedDelta == null || body.packedDelta === 0) {
          return new Response(JSON.stringify({ ok: false }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          })
        }
        const prev = await this.ctx.storage.get<IntegrationPending>('integrationPending')
        const firstAt = prev?.firstAt ?? Date.now()
        const packedDelta = (prev?.packedDelta ?? 0) + body.packedDelta
        await this.ctx.storage.put('integrationPending', {
          mandantId: body.mandantId,
          vacationId: body.vacationId,
          packedDelta,
          firstAt,
        } satisfies IntegrationPending)
        const trailing = Date.now() + INTEGRATION_DEBOUNCE_MS
        const maxWait = firstAt + INTEGRATION_DEBOUNCE_MAX_MS
        await this.ctx.storage.setAlarm(Math.min(trailing, maxWait))
        return new Response(JSON.stringify({ ok: true }), {
          headers: { 'Content-Type': 'application/json' },
        })
      } catch (err) {
        console.warn('schedule-integration failed:', err)
        return new Response(JSON.stringify({ ok: false }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })
      }
    }

    if (url.pathname === '/internal/clear-integration' && request.method === 'POST') {
      try {
        await this.ctx.storage.deleteAlarm()
        await this.ctx.storage.delete('integrationPending')
      } catch (err) {
        console.warn('clear-integration failed:', err)
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // WebSocket-Upgrade von Clients
    const upgradeHeader = request.headers.get('Upgrade')
    if (!upgradeHeader || upgradeHeader !== 'websocket') {
      return new Response('WebSocket upgrade expected', { status: 426 })
    }

    const webSocketPair = new WebSocketPair()
    const [client, server] = Object.values(webSocketPair)

    if (!client || !server) {
      return new Response('Invalid WebSocket pair', { status: 500 })
    }

    // Hibernation-fähige WebSocket-Verbindung akzeptieren
    this.ctx.acceptWebSocket(server)

    const id = crypto.randomUUID()
    // Vom Worker geprüft und gesetzt (#405) – für die erneute Prüfung vor späteren Nachrichten
    const teilnehmer = parseTeilnehmer(request.headers.get(PACKING_SYNC_TEILNEHMER_HEADER)) ?? undefined
    const session: SocketSession = { id, teilnehmer }
    // Verbindung an das DO „anhängen“, damit sie nach Hibernation rekonstruierbar ist
    server.serializeAttachment(session)
    this.sessions.set(server, session)

    return new Response(null, {
      status: 101,
      webSocket: client,
    })
  }

  /** Nach Debounce: gebündelten packedDelta an Integrations-Pipeline übergeben. */
  async alarm(): Promise<void> {
    const pending = await this.ctx.storage.get<IntegrationPending>('integrationPending')
    await this.ctx.storage.delete('integrationPending')
    if (!pending?.vacationId || !pending.packedDelta || !this.env.DB) return

    try {
      await processIntegrationDebounced(this.env.DB, pending.mandantId, pending.vacationId, pending.packedDelta)
    } catch (err) {
      console.warn('PackingSyncDO integration alarm failed:', err)
    }
  }

  /**
   * Bestehende Verbindungen erneut prüfen (#405): Die Anmeldung wird nur beim Verbindungsaufbau
   * geprüft – ohne diese Prüfung bekäme ein aus dem Team entferntes Mitglied (oder ein Gerät mit
   * widerrufener Sitzung) weiter Packlisten-Änderungen. Gedrosselt auf eine D1-Abfrage je
   * `TEILNEHMER_PRUEFUNG_MS`; Verbindungen ohne Teilnehmer (vor diesem Stand) bleiben unberührt.
   */
  private async pruefeTeilnehmer(): Promise<void> {
    const db = this.env.DB
    if (!db || Date.now() - this.letzteTeilnehmerPruefung < TEILNEHMER_PRUEFUNG_MS) return
    const mitTeilnehmer = [...this.sessions].filter(
      (eintrag): eintrag is [WebSocket, Required<SocketSession>] => !!eintrag[1].teilnehmer
    )
    if (mitTeilnehmer.length === 0) return
    this.letzteTeilnehmerPruefung = Date.now()
    try {
      const istGueltig = await gueltigeSocketTeilnehmer(db, mitTeilnehmer.map(([, s]) => s.teilnehmer))
      for (const [ws, s] of mitTeilnehmer) {
        if (istGueltig(s.teilnehmer)) continue
        this.sessions.delete(ws)
        try {
          ws.close(CLOSE_KEIN_ZUGRIFF, 'Kein Zugriff mehr')
        } catch {
          // Verbindung evtl. schon geschlossen
        }
      }
    } catch (err) {
      // D1 nicht erreichbar: lieber senden als die Packliste aller Mitglieder einfrieren
      console.warn('PackingSyncDO: Teilnehmer-Prüfung fehlgeschlagen:', err)
    }
  }

  // Broadcast-Nachricht an alle verbundenen WebSockets senden (vorher Zugriff prüfen)
  private async broadcastToAll(message: object): Promise<void> {
    await this.pruefeTeilnehmer()
    const payload = JSON.stringify(message)
    this.sessions.forEach((_, ws) => {
      try {
        ws.send(payload)
      } catch {
        // Verbindung evtl. schon geschlossen
      }
    })
  }

  // Wird vom Runtime aufgerufen, wenn eine WebSocket-Verbindung sauber schließt
  async webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): Promise<void> {
    ws.close()
    this.sessions.delete(ws)
  }
}
