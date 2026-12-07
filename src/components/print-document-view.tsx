'use client'

/**
 * Druckfreundliche Darstellung eines `PrintDocument` (#325) – Packliste und Checklisten.
 * Abschnitte als Tabelle mit `thead`: Browser wiederholen die Überschrift auf Folgeseiten.
 * Blöcke brechen nicht mitten im Block um; Seitenzahl über `@page`.
 */
import { CheckSquare, Square } from 'lucide-react'
import type { PrintDocument, PrintEntry, PrintLayout } from '@/lib/print-document'
import { cn } from '@/lib/utils'
import { formatDate } from '@/lib/i18n/format'
import { useTranslations } from 'next-intl'

type Props = {
  doc: PrintDocument
  layout: PrintLayout
  /** Leertext, wenn nach Filtern nichts übrig bleibt */
  emptyText?: string
}

const pageCss = (pageLabel: string) => `
@page {
  size: A4;
  margin: 14mm 12mm 16mm;
  @bottom-right { content: ${JSON.stringify(`${pageLabel} `)} counter(page) " / " counter(pages); font-size: 9pt; color: #444; }
}
@media print {
  .print-section thead { display: table-header-group; }
  .print-section tr, .print-block { break-inside: avoid; page-break-inside: avoid; }
}
`

function Box({ done, large }: { done: boolean; large: boolean }) {
  const Icon = done ? CheckSquare : Square
  return (
    <Icon
      className={cn(
        'shrink-0 print:text-black',
        large ? 'h-5 w-5 mt-0.5' : 'h-4 w-4 mt-0.5',
        done ? 'text-primary' : 'text-muted-foreground'
      )}
      aria-hidden
    />
  )
}

function EntryRow({ entry, layout }: { entry: PrintEntry; layout: PrintLayout }) {
  const { large, personCheckboxes } = layout
  return (
    <li className="flex items-start gap-2">
      {entry.info ? (
        <span className="w-4 shrink-0 text-center text-muted-foreground print:text-black" aria-hidden>
          •
        </span>
      ) : (
        <>
          <Box done={entry.done} large={large} />
          <span className="sr-only">{entry.done ? 'Erledigt:' : 'Offen:'}</span>
        </>
      )}
      <span className="min-w-0">
        <span
          className={cn(
            entry.done &&
              !entry.info &&
              'text-muted-foreground line-through print:no-underline print:text-black'
          )}
        >
          {entry.anzahl > 1 && <span className="tabular-nums">{entry.anzahl} × </span>}
          {entry.text}
        </span>
        {entry.personen.length > 0 &&
          (personCheckboxes ? (
            <span className="flex flex-wrap gap-x-3 gap-y-0.5 pt-0.5">
              {entry.personen.map((p) => (
                <span key={p.name} className="inline-flex items-center gap-1 text-xs">
                  <Box done={p.done} large={false} />
                  {p.name}
                </span>
              ))}
            </span>
          ) : (
            <span className="block text-xs text-muted-foreground print:text-black">
              {entry.personen.map((p) => (p.done ? `${p.name} ✓` : p.name)).join(', ')}
            </span>
          ))}
        {entry.note && (
          <span className="block text-xs italic text-muted-foreground print:text-black">
            {entry.note}
          </span>
        )}
      </span>
    </li>
  )
}

export function PrintDocumentView({ doc, layout, emptyText }: Props) {
  const t = useTranslations('print.view')
  const stand = formatDate(new Date())
  const percent = doc.total > 0 ? Math.round((doc.done / doc.total) * 100) : 0

  return (
    <article
      className={cn(
        'space-y-5 print:space-y-3 text-foreground print:text-black',
        layout.large ? 'text-base sm:text-lg print:text-[13pt]' : 'text-sm print:text-[10pt]'
      )}
    >
      <style>{pageCss(t('page'))}</style>
      <header className="space-y-1 border-b border-subtle pb-2 print:border-black/40">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-brand-heading print:text-black">
          {doc.title}
        </h1>
        <p className="text-xs sm:text-sm text-muted-foreground print:text-black">
          {[
            doc.subtitle,
            t('stand', { date: stand }),
            t(`progress.${doc.kind}`, { done: doc.done, total: doc.total, percent }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </header>

      {doc.sections.length === 0 ? (
        <p className="text-muted-foreground">{emptyText ?? t('empty')}</p>
      ) : (
        doc.sections.map((section) => (
          <table key={section.title} className="print-section w-full border-collapse">
            <thead>
              <tr>
                <th className="text-left font-semibold text-brand-heading border-b border-subtle pb-1 print:text-black print:border-black/40">
                  {section.title}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="pt-2 align-top">
                  <div
                    className={cn(
                      'gap-6',
                      layout.columns === 2 && 'sm:columns-2 print:columns-2'
                    )}
                  >
                    {section.blocks.map((block, bi) => (
                      <div key={`${block.title ?? ''}-${bi}`} className="print-block break-inside-avoid mb-3">
                        {block.title && (
                          <h3 className="font-medium text-muted-foreground mb-1 print:text-black">
                            {block.title}
                          </h3>
                        )}
                        <ul className="space-y-1">
                          {block.entries.map((entry, i) => (
                            <EntryRow key={`${entry.text}-${i}`} entry={entry} layout={layout} />
                          ))}
                        </ul>
                      </div>
                    ))}
                    {layout.blankLines > 0 && (
                      <ul className="print-block break-inside-avoid space-y-2 pt-1" aria-hidden>
                        {Array.from({ length: layout.blankLines }, (_, i) => (
                          <li key={i} className="flex items-end gap-2">
                            <Box done={false} large={layout.large} />
                            <span className="flex-1 border-b border-dotted border-muted-foreground/60 h-5 print:border-black/50" />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        ))
      )}
    </article>
  )
}
