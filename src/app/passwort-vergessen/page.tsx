import Link from 'next/link'
import { getTranslations } from 'next-intl/server'
import { AppLogo } from '@/components/app-logo'
import { PasswortLinkFormular } from '@/components/passwort-link-formular'
import { Button } from '@/components/ui/button'
import { mailMitLinkMoeglich } from '@/lib/mail/app-url'
import type { MailUmgebung } from '@/lib/mail/mail-transport'

// Ob Mails verschickt werden, steht in den Worker-Variablen – nicht zur Build-Zeit einfrieren
export const dynamic = 'force-dynamic'

/** Mit E-Mail-Versand: Link anfordern (#535); ohne: Hinweis auf den Administrator */
export default async function PasswortVergessenPage() {
  const t = await getTranslations('allgemein.passwortVergessen')
  const perMail = mailMitLinkMoeglich(process.env as unknown as MailUmgebung)
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-scroll-pattern p-4">
      <div className="w-full max-w-md space-y-8">
        <div className="flex flex-col items-center gap-3">
          <AppLogo size="default" variant="centered" />
          <div className="text-center">
            <h2 className="text-xl font-semibold text-brand-heading">{t('title')}</h2>
            <p className="text-muted-foreground mt-2">{perMail ? t('anleitung') : t('description')}</p>
          </div>
        </div>

        {perMail && <PasswortLinkFormular />}

        <Button asChild variant={perMail ? 'outline' : 'default'} className="w-full">
          <Link href="/login">{t('backToLogin')}</Link>
        </Button>
      </div>
    </div>
  )
}
