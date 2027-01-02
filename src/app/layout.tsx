import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { ChunkLoadRecovery } from '@/components/chunk-load-recovery'
import { PwaUpdatePrompt } from '@/components/pwa-update-prompt'
import { ThemeProvider } from '@/components/theme-provider'
import { AuthProvider } from '@/components/auth-provider'
import { QueryProvider } from '@/components/query-provider'
import { BookingImportBadgeProvider } from '@/components/booking-import-badge-provider'
import { MustChangePasswordGuard } from '@/components/must-change-password-guard'
import { OfflineBanner } from '@/components/offline-banner'
import { ReiseModusProvider } from '@/components/reise-modus-provider'
import { LayoutChildren } from '@/components/layout-children'
import { PushNavigateListener } from '@/components/push-navigate-listener'
import { Toaster } from '@/components/ui/sonner'
import { ErfolgsMeldung } from '@/components/erfolgs-meldung'
import { OnboardingStart } from '@/components/onboarding-start'
import { STARTSEITE_SKRIPT } from '@/lib/startseite'
import { I18nSetup } from '@/components/i18n-setup'
import { NextIntlClientProvider } from 'next-intl'
import { getLocale } from 'next-intl/server'
import './globals.css'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin']
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin']
})

export const metadata: Metadata = {
  title: 'Camping Packliste App',
  description: 'Eine intelligente Camping-Packlisten-App mit Offline-Funktionalität und Echtzeit-Kollaboration',
  manifest: '/manifest.json',
  keywords: ['camping', 'packliste', 'offline', 'pwa'],
  authors: [{ name: 'Camping App Team' }],
  icons: {
    icon: [{ url: '/icon.svg', type: 'image/svg+xml' }],
    apple: '/apple-icon',
  },
  openGraph: {
    title: 'Camping Packliste App',
    description: 'Packlisten, Ausrüstung und Campingplätze für euren Urlaub',
    type: 'website',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: '#2d4f1e',
}

export default async function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode
}>) {
  // Sprache aus next-intl (#350) – solange nur Deutsch existiert, ohne Cookies/Header (statisch)
  const locale = await getLocale()
  return (
    <html lang={locale} className="scroll-smooth overflow-x-clip" suppressHydrationWarning>
      <head>
        {/* Gewählte Startseite öffnen, bevor „Heute“ erscheint (#525) */}
        <script dangerouslySetInnerHTML={{ __html: STARTSEITE_SKRIPT }} />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="Packliste" />
        <link
          href="https://fonts.googleapis.com/icon?family=Material+Icons"
          rel="stylesheet"
        />
      </head>
      <body className={`${geistSans.variable} ${geistMono.variable} font-sans antialiased text-foreground overflow-x-clip`}>
        <NextIntlClientProvider>
        <I18nSetup />
        <ThemeProvider>
          <QueryProvider>
          <AuthProvider>
            <BookingImportBadgeProvider>
            <OfflineBanner />
            <MustChangePasswordGuard>
              <ReiseModusProvider>
                <div className="w-full max-w-full overflow-x-clip">
                  {/* Nicht direkt ins <div>: siehe LayoutChildren (Hydration-Fehler #418) */}
                  <LayoutChildren>{children}</LayoutChildren>
                </div>
                <OnboardingStart />
              </ReiseModusProvider>
            </MustChangePasswordGuard>
            <PushNavigateListener />
            <ChunkLoadRecovery />
            <PwaUpdatePrompt />
            <Toaster />
            <ErfolgsMeldung />
            </BookingImportBadgeProvider>
          </AuthProvider>
          </QueryProvider>
        </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  )
}
