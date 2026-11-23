'use client'

/**
 * Öffentliche Nur-Lese-Packliste per Teilen-Link (#257) – ohne Login und ohne App-Menü.
 */
import { useParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { Printer } from 'lucide-react'
import { AppLogo } from '@/components/app-logo'
import { BrandSpinner } from '@/components/brand-spinner'
import { Button } from '@/components/ui/button'
import { PacklisteReadonlyView } from '@/components/packliste-readonly-view'
import { fetchApiData } from '@/lib/api-query'
import type { ReadonlyPackliste } from '@/lib/packliste-readonly'

export default function GeteiltePacklistePage() {
  const { token } = useParams<{ token: string }>()
  const query = useQuery({
    queryKey: ['public-packliste', token],
    queryFn: () =>
      fetchApiData<ReadonlyPackliste>(`/api/public/packliste/${encodeURIComponent(token)}`, {
        cache: 'no-store',
      }),
    retry: false,
  })

  return (
    <main className="min-h-dvh bg-background print:bg-white">
      <div className="mx-auto max-w-4xl px-4 py-4 space-y-6 print:p-0 print:max-w-none">
        <div className="flex items-center gap-3 print:hidden">
          <AppLogo />
          <span className="text-xs text-muted-foreground">Geteilte Packliste · nur lesen</span>
          {query.data && (
            <Button type="button" variant="outline" className="ml-auto" onClick={() => window.print()}>
              <Printer className="h-4 w-4 mr-2" aria-hidden />
              Drucken
            </Button>
          )}
        </div>
        {query.isPending ? (
          <BrandSpinner label="Packliste wird geladen" />
        ) : query.isError ? (
          <p className="text-sm text-muted-foreground">
            Dieser Link ist ungültig oder wurde widerrufen.
          </p>
        ) : (
          <PacklisteReadonlyView data={query.data} />
        )}
      </div>
    </main>
  )
}
