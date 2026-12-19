import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { AppLogo } from '@/components/app-logo'
import { getTranslations } from 'next-intl/server'

export default async function PasswortVergessenPage() {
  const t = await getTranslations('allgemein.passwortVergessen')
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-scroll-pattern p-4">
      <div className="w-full max-w-md space-y-8">
        <div className="flex flex-col items-center gap-3">
          <AppLogo size="default" variant="centered" />
          <div className="text-center">
            <h2 className="text-xl font-semibold text-brand-heading">{t('title')}</h2>
            <p className="text-gray-600 mt-2">
              {t('description')}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <Button asChild className="w-full">
            <Link href="/login">{t('backToLogin')}</Link>
          </Button>
        </div>
      </div>
    </div>
  )
}
