import Link from 'next/link'
import { getCloudflareContext } from '@opennextjs/cloudflare'
import { getTranslations } from 'next-intl/server'
import { AppLogo } from '@/components/app-logo'
import { Button } from '@/components/ui/button'

// Kontakt kommt aus der Worker-Variable – nicht zur Build-Zeit einfrieren
export const dynamic = 'force-dynamic'

/** Kontakt für Auskunft/Löschung (Worker-Variable `DATENSCHUTZ_KONTAKT`, z. B. eine E-Mail-Adresse) */
async function datenschutzKontakt(): Promise<string | null> {
  let wert: unknown
  try {
    const { env } = await getCloudflareContext({ async: true })
    wert = (env as unknown as Record<string, unknown>).DATENSCHUTZ_KONTAKT
  } catch {
    wert = undefined
  }
  wert ??= process.env.DATENSCHUTZ_KONTAKT
  return typeof wert === 'string' && wert.trim() ? wert.trim() : null
}

/** Kurze Datenschutzinfo für den Testkreis (#411) – ohne Anmeldung erreichbar */
export default async function DatenschutzPage() {
  const t = await getTranslations('allgemein.datenschutz')
  const kontakt = await datenschutzKontakt()

  const abschnitte: Array<{ titel: string; punkte: string[] }> = [
    { titel: t('datenTitle'), punkte: [t('datenKonto'), t('datenTeam'), t('datenTechnik'), t('datenKeinTracking')] },
    { titel: t('ortTitle'), punkte: [t('ortCloudflare'), t('ortGeraet'), t('ortTeam')] },
    {
      titel: t('fremdTitle'),
      punkte: [
        t('fremdGoogle'),
        t('fremdOpenRouter'),
        t('fremdBuchungsmail'),
        t('fremdMail'),
        t('fremdWetter'),
        t('fremdKarten'),
        t('fremdPush'),
        t('fremdFeedback'),
      ],
    },
    {
      titel: t('rechteTitle'),
      punkte: [t('rechteTeam'), kontakt ? t('rechteKontaktMit', { kontakt }) : t('rechteKontaktOhne')],
    },
  ]

  return (
    <div className="min-h-dvh bg-scroll-pattern p-4">
      <div className="mx-auto w-full max-w-2xl space-y-6 py-8">
        <div className="flex flex-col items-center gap-3">
          <AppLogo size="default" variant="centered" />
          <h1 className="text-xl font-semibold text-brand-heading">{t('title')}</h1>
        </div>
        <div className="space-y-6 rounded-xl border border-subtle bg-card p-5 shadow-sm">
          <p className="text-sm text-muted-foreground">{t('intro')}</p>
          {abschnitte.map((a) => (
            <section key={a.titel} className="space-y-2">
              <h2 className="text-base font-semibold text-brand-heading">{a.titel}</h2>
              <ul className="list-disc space-y-1.5 pl-5 text-sm">
                {a.punkte.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <Button asChild variant="outline" className="w-full">
          <Link href="/">{t('zurueck')}</Link>
        </Button>
      </div>
    </div>
  )
}
