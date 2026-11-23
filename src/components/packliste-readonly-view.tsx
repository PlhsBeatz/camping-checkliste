'use client'

/**
 * Nur-Lese-Packliste (#257) – Druckansicht und geteilter Link.
 * Druckfreundlich: keine Schatten, Kategorien brechen nicht mitten im Block um.
 */
import { CheckSquare, Square } from 'lucide-react'
import type { ReadonlyPackliste } from '@/lib/packliste-readonly'
import { cn } from '@/lib/utils'

type Props = {
  data: ReadonlyPackliste
  /** Gepackte Einträge ausblenden (z. B. „nur Offenes drucken“) */
  hidePacked?: boolean
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('de-DE')
}

export function PacklisteReadonlyView({ data, hidePacked = false }: Props) {
  const groups = data.groups
    .map((g) => ({
      ...g,
      kategorien: g.kategorien
        .map((k) => ({
          ...k,
          items: hidePacked ? k.items.filter((i) => !i.gepackt) : k.items,
        }))
        .filter((k) => k.items.length > 0),
    }))
    .filter((g) => g.kategorien.length > 0)

  return (
    <article className="space-y-6 print:space-y-4">
      <header className="space-y-1">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-heading print:text-black">
          {data.titel}
        </h1>
        <p className="text-sm text-muted-foreground print:text-black">
          {formatDate(data.startdatum)} – {formatDate(data.enddatum)} · {data.gepackt} von{' '}
          {data.total} gepackt
        </p>
      </header>

      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {data.total === 0 ? 'Die Packliste ist noch leer.' : 'Alles gepackt.'}
        </p>
      ) : (
        groups.map((group) => (
          <section key={group.hauptkategorie} className="space-y-3 print:space-y-2">
            <h2 className="text-base font-semibold text-brand-heading border-b border-subtle pb-1 print:text-black print:border-black/40">
              {group.hauptkategorie}
            </h2>
            <div className="grid gap-4 sm:grid-cols-2 print:grid-cols-2 print:gap-3">
              {group.kategorien.map((kat) => (
                <section key={kat.kategorie} className="break-inside-avoid">
                  <h3 className="text-sm font-medium text-muted-foreground mb-1 print:text-black">
                    {kat.kategorie}
                  </h3>
                  <ul className="space-y-1">
                    {kat.items.map((item, i) => {
                      const Icon = item.gepackt ? CheckSquare : Square
                      return (
                        <li key={`${item.was}-${i}`} className="flex items-start gap-2 text-sm">
                          <Icon
                            className={cn(
                              'h-4 w-4 mt-0.5 shrink-0',
                              item.gepackt
                                ? 'text-primary print:text-black'
                                : 'text-muted-foreground print:text-black',
                            )}
                            aria-hidden
                          />
                          <span className="sr-only">{item.gepackt ? 'Gepackt:' : 'Offen:'}</span>
                          <span className="min-w-0">
                            <span
                              className={cn(
                                item.gepackt &&
                                  'text-muted-foreground line-through print:no-underline print:text-black',
                              )}
                            >
                              {item.anzahl > 1 && (
                                <span className="tabular-nums">{item.anzahl} × </span>
                              )}
                              {item.was}
                            </span>
                            {item.personen.length > 0 && (
                              <span className="block text-xs text-muted-foreground print:text-black">
                                {item.personen
                                  .map((p) => (p.gepackt ? `${p.name} ✓` : p.name))
                                  .join(', ')}
                              </span>
                            )}
                            {item.bemerkung && (
                              <span className="block text-xs italic text-muted-foreground print:text-black">
                                {item.bemerkung}
                              </span>
                            )}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
            </div>
          </section>
        ))
      )}
    </article>
  )
}
