'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { NavigationSidebar } from '@/components/navigation-sidebar'
import { cn } from '@/lib/utils'

/**
 * Gemeinsamer Seitenrahmen am PC: Inhalt beginnt 32 px neben der Navigation und ist höchstens
 * 1280 px breit. Freier Platz liegt nur rechts – so bleiben Titel und Kanten beim Seitenwechsel stehen.
 * Ausgenommen sind Seitenkopf und Elemente mit `data-rahmenlos` (FABs, Ausrüstungstabelle).
 */
const RAHMEN_KLASSEN =
  'lg:px-8 [&>:not([data-page-header],[data-rahmenlos])]:w-full [&>:not([data-page-header],[data-rahmenlos])]:max-w-[1280px]'

/** Breite des Rahmens für Teile, die selbst in einer breiteren Fläche liegen (Kopfzeile, Tabellenfilter) */
export const RAHMEN_BREITE = 'max-w-[1280px]'

/**
 * FAB rechts neben dem Rahmen, bei wenig Platz in der Fensterecke.
 * 1672 px = Navigation 280 + Abstand 32 + Rahmen 1280 + Abstand 24 + Button 56
 */
export const RAHMEN_FAB = 'lg:right-[max(2rem,calc(100%-1672px))]'

type PageShellContextValue = {
  openNav: () => void
  closeNav: () => void
  /** Seite nutzt den gemeinsamen Seitenrahmen */
  rahmen: boolean
}

const PageShellContext = createContext<PageShellContextValue | null>(null)

/** `true`, wenn die umgebende Seite den gemeinsamen Rahmen nutzt; außerhalb von PageShell `false`. */
export function useImSeitenrahmen(): boolean {
  return useContext(PageShellContext)?.rahmen ?? false
}

/** Nav-Öffnen für PageHeader (nur innerhalb von PageShell). */
export function usePageShell(): PageShellContextValue {
  const ctx = useContext(PageShellContext)
  if (!ctx) {
    throw new Error('usePageShell muss innerhalb von PageShell verwendet werden')
  }
  return ctx
}

interface PageShellProps {
  children: ReactNode
  /** Portale/Modals außerhalb der Content-Spalte */
  afterContent?: ReactNode
  /** Klassen auf der Spalte neben der Sidebar (`lg:ml-[280px]`) */
  contentClassName?: string
  /** Klassen auf dem inneren `container` */
  containerClassName?: string
  /** Gemeinsamer Seitenrahmen (linksbündig, höchstens 1280 px); FAB und Dialoge dann in `afterContent` */
  rahmen?: boolean
  /** Kein container-Wrapper – Content füllt die Spalte selbst */
  bare?: boolean
  /** Eigene Seitenleiste statt der App-Navigation (Betriebsbereich, #410) */
  sidebar?: (props: { isOpen: boolean; onClose: () => void }) => ReactNode
}

/**
 * Kanonisches App-Chrome: Sidebar + Content-Spalte + Body-Scroll-Lock bei offenem Menü.
 * Einstellungen/Stammdaten: ConfigPageLayout (baut intern darauf auf).
 */
export function PageShell({
  children,
  afterContent,
  contentClassName,
  containerClassName,
  rahmen = false,
  bare = false,
  sidebar,
}: PageShellProps) {
  const [showNav, setShowNav] = useState(false)
  const openNav = useCallback(() => setShowNav(true), [])
  const closeNav = useCallback(() => setShowNav(false), [])

  useEffect(() => {
    if (showNav) {
      document.body.style.overflow = 'hidden'
      document.documentElement.style.overflow = 'hidden'
    } else {
      document.body.style.overflow = ''
      document.documentElement.style.overflow = ''
    }
    return () => {
      document.body.style.overflow = ''
      document.documentElement.style.overflow = ''
    }
  }, [showNav])

  const ctx = useMemo(
    () => ({ openNav, closeNav, rahmen }),
    [openNav, closeNav, rahmen]
  )

  return (
    <PageShellContext.Provider value={ctx}>
      {/* min-h-dvh statt min-h-screen: 100vh ist im Mobile-Browser oft höher als
          der sichtbare Bereich (URL-Leiste) → leichter Geister-Scroll bei wenig Content. */}
      <div className="flex min-h-dvh max-w-full overflow-x-clip">
        {sidebar ? sidebar({ isOpen: showNav, onClose: closeNav }) : <NavigationSidebar isOpen={showNav} onClose={closeNav} />}

        <div
          className={cn(
            'flex-1 min-h-dvh min-w-0 transition-all duration-300',
            'lg:ml-[280px]',
            contentClassName
          )}
        >
          {bare ? (
            children
          ) : (
            <div
              className={cn(
                'container mx-auto p-4 md:p-6 max-w-full',
                rahmen && RAHMEN_KLASSEN,
                containerClassName
              )}
            >
              {children}
            </div>
          )}
        </div>

        {afterContent}
      </div>
    </PageShellContext.Provider>
  )
}
