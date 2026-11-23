'use client'

/**
 * Nur-Lese-Links einer Packliste verwalten (#257): anlegen, kopieren, widerrufen.
 * Der Link ist nur direkt nach dem Anlegen vollständig sichtbar (Token wird gehasht gespeichert).
 */
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Link2Off } from 'lucide-react'
import { toast } from 'sonner'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ListTile } from '@/components/list-tile'
import { ListSkeleton } from '@/components/list-skeleton'
import { fetchApiData } from '@/lib/api-query'
import type { PacklisteShareLink } from '@/lib/db/share-links'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  vacationId: string
}

function formatDateTime(raw: string | null): string {
  if (!raw) return '–'
  const d = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`)
  return Number.isNaN(d.getTime())
    ? raw
    : d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })
}

export function PacklisteShareDialog({ open, onOpenChange, vacationId }: Props) {
  const queryClient = useQueryClient()
  const queryKey = ['vacations', 'share-links', vacationId] as const
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [newUrl, setNewUrl] = useState<string | null>(null)

  const linksQuery = useQuery({
    queryKey,
    queryFn: () =>
      fetchApiData<PacklisteShareLink[]>(`/api/vacations/${vacationId}/share-links`, {
        cache: 'no-store',
      }),
    enabled: open,
  })

  const copy = (text: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => toast.success('Link kopiert'))
      .catch(() => toast.error('Kopieren nicht möglich'))
  }

  const create = async () => {
    setBusy(true)
    try {
      const data = await fetchApiData<{
        link: PacklisteShareLink
        token: string
      }>(`/api/vacations/${vacationId}/share-links`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() || undefined }),
      })
      const url = `${window.location.origin}/geteilt/${data.token}`
      setNewUrl(url)
      setName('')
      copy(url)
      await queryClient.invalidateQueries({ queryKey })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Link konnte nicht angelegt werden')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (linkId: string) => {
    setBusy(true)
    try {
      await fetchApiData<{ revoked: boolean }>(
        `/api/vacations/${vacationId}/share-links?linkId=${encodeURIComponent(linkId)}`,
        { method: 'DELETE' },
      )
      toast.success('Link widerrufen')
      await queryClient.invalidateQueries({ queryKey })
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Widerrufen fehlgeschlagen')
    } finally {
      setBusy(false)
    }
  }

  const links = linksQuery.data ?? []
  const active = links.filter((l) => !l.revoked_at)

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={(o) => {
        if (!o) setNewUrl(null)
        onOpenChange(o)
      }}
      title="Packliste teilen"
      description="Wer den Link hat, sieht die Packliste ohne Anmeldung – nur lesen, nichts ändern."
    >
      <div className="space-y-5">
        <form
          className="flex flex-col sm:flex-row gap-2 sm:items-end"
          onSubmit={(e) => {
            e.preventDefault()
            void create()
          }}
        >
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="share-link-name">Bezeichnung (optional)</Label>
            <Input
              id="share-link-name"
              value={name}
              maxLength={100}
              placeholder="z. B. Oma & Opa"
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Button type="submit" disabled={busy}>
            Link erstellen
          </Button>
        </form>

        {newUrl && (
          <div className="rounded-lg border border-subtle bg-brand-muted p-3 space-y-2">
            <p className="text-sm font-medium">Neuer Link – nur jetzt vollständig sichtbar:</p>
            <div className="flex gap-2">
              <Input
                readOnly
                value={newUrl}
                aria-label="Teilen-Link"
                onFocus={(e) => e.target.select()}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => copy(newUrl)}
                aria-label="Link kopieren"
              >
                <Copy className="h-4 w-4" aria-hidden />
              </Button>
            </div>
          </div>
        )}

        <div className="space-y-2">
          <h3 className="text-sm font-medium">Aktive Links</h3>
          {linksQuery.isPending ? (
            <ListSkeleton rows={2} label="Links werden geladen" />
          ) : active.length === 0 ? (
            <p className="text-sm text-muted-foreground">Noch keine aktiven Links.</p>
          ) : (
            <ul className="space-y-2">
              {active.map((l) => (
                <li key={l.id}>
                  <ListTile className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium truncate">
                        {l.name || `${l.token_prefix}…`}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Erstellt {formatDateTime(l.created_at)} · zuletzt geöffnet{' '}
                        {formatDateTime(l.last_used_at)}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => void revoke(l.id)}
                    >
                      <Link2Off className="h-4 w-4 mr-1.5" aria-hidden />
                      Widerrufen
                    </Button>
                  </ListTile>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </ResponsiveModal>
  )
}
