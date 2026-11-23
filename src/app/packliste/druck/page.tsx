'use client'

/**
 * Druckansicht der Packliste (#257): /packliste/druck?urlaub=<id>
 * Ohne App-Menü (bewusste Ausnahme wie Login) – Browser-Druck bzw. „Als PDF speichern“.
 */
import { Suspense, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { BackLink } from '@/components/back-link'
import { BrandSpinner } from '@/components/brand-spinner'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { PacklisteReadonlyView } from '@/components/packliste-readonly-view'
import { useVacationsQuery } from '@/hooks/use-stammdaten-queries'
import { fetchApiData } from '@/lib/api-query'
import { toReadonlyPackliste } from '@/lib/packliste-readonly'
import type { PackingItem } from '@/lib/db/types'

function DruckInner() {
  const vacationId = useSearchParams().get('urlaub')
  const [hidePacked, setHidePacked] = useState(false)
  const vacationsQuery = useVacationsQuery()
  const vacation = vacationsQuery.data?.find((v) => v.id === vacationId) ?? null

  const itemsQuery = useQuery({
    queryKey: ['packing-items', 'druck', vacationId],
    queryFn: () =>
      fetchApiData<PackingItem[]>(
        `/api/packing-items?vacationId=${encodeURIComponent(vacationId ?? '')}`,
        { cache: 'no-store' }
      ),
    enabled: Boolean(vacationId),
  })

  const data = useMemo(
    () => (vacation && itemsQuery.data ? toReadonlyPackliste(vacation, itemsQuery.data) : null),
    [vacation, itemsQuery.data]
  )

  const backHref = vacationId ? `/packliste?vacation=${encodeURIComponent(vacationId)}` : '/packliste'

  let content: React.ReactNode
  if (!vacationId) {
    content = <p className="text-sm text-muted-foreground">Kein Urlaub ausgewählt.</p>
  } else if (itemsQuery.isError || (vacationsQuery.isFetched && !vacation)) {
    content = <p className="text-sm text-destructive">Packliste konnte nicht geladen werden.</p>
  } else if (!data) {
    content = <BrandSpinner label="Packliste wird geladen" />
  } else {
    content = <PacklisteReadonlyView data={data} hidePacked={hidePacked} />
  }

  return (
    <main className="min-h-dvh bg-background print:bg-white">
      <div className="mx-auto max-w-4xl px-4 py-4 space-y-6 print:p-0 print:max-w-none">
        <div className="flex flex-wrap items-center gap-3 print:hidden">
          <BackLink href={backHref} label="Zur Packliste" />
          <div className="flex items-center gap-2 ml-auto">
            <Switch id="druck-hide-packed" checked={hidePacked} onCheckedChange={setHidePacked} />
            <Label htmlFor="druck-hide-packed" className="text-sm">
              Nur Offenes
            </Label>
          </div>
          <Button type="button" onClick={() => window.print()} disabled={!data}>
            <Printer className="h-4 w-4 mr-2" aria-hidden />
            Drucken / PDF
          </Button>
        </div>
        {content}
      </div>
    </main>
  )
}

export default function PacklisteDruckPage() {
  return (
    <Suspense fallback={<BrandSpinner label="Wird geladen…" />}>
      <DruckInner />
    </Suspense>
  )
}
