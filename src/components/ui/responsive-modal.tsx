'use client'

import * as React from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from '@/components/ui/drawer'
import { cn } from '@/lib/utils'

/** Breakpoint: sm = 640px - Drawer unterhalb, Dialog oberhalb */
const useIsMobile = () => {
  const [isMobile, setIsMobile] = React.useState<boolean | undefined>(undefined)

  React.useEffect(() => {
    const mql = window.matchMedia('(max-width: 639px)')
    const onChange = () => setIsMobile(mql.matches)
    setIsMobile(mql.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])

  return !!isMobile
}

const DRAWER_STATE_KEY = 'responsive_modal_drawer'

type DrawerEintrag = {
  close: () => void
  /** Zurück innerhalb des Drawers; `true` = erledigt, der Drawer bleibt offen */
  zurueck: (animiert?: boolean) => boolean
  /** Verlaufseintrag anlegen, den die Zurück-Taste verbraucht */
  verlauf: () => void
}

/** Stack der geöffneten Drawer (zuletzt geöffneter = oben). Nur der oberste reagiert auf Zurück. */
const drawerCloseStack: DrawerEintrag[] = []

/** Einmalig hochzählen, damit jeder Drawer seinen History-Eintrag eindeutig erkennt. */
let drawerHistoryIdSeq = 0

/**
 * Wenn wir den History-Eintrag selbst per history.back() entfernen (manuelles Schließen),
 * darf der folgende popstate keinen weiteren Drawer schließen.
 */
let ignoreNextPopState = false

function handleDrawerPopState(event: PopStateEvent) {
  if (ignoreNextPopState) {
    ignoreNextPopState = false
    return
  }
  const oben = drawerCloseStack[drawerCloseStack.length - 1]
  if (!oben) return
  if (oben.zurueck(event.hasUAVisualTransition)) {
    oben.verlauf()
    return
  }
  drawerCloseStack.pop()
  oben.close()
}

/** Noch nicht in den DOM-Typen; fehlt in Safari und Firefox. */
type CloseWatcherLike = EventTarget & { destroy: () => void }

function neuerCloseWatcher(): CloseWatcherLike | null {
  const Klasse = (window as unknown as { CloseWatcher?: new () => CloseWatcherLike }).CloseWatcher
  return Klasse ? new Klasse() : null
}

let globalPopstateListenerAdded = false
function ensureGlobalPopstateListener() {
  if (typeof window === 'undefined' || globalPopstateListenerAdded) return
  globalPopstateListenerAdded = true
  window.addEventListener('popstate', handleDrawerPopState)
}

export interface ResponsiveModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title?: React.ReactNode
  /** Kleiner Zusatz rechts neben dem Titel, z. B. „Angelegt 15.03.2026“ */
  titleAside?: React.ReactNode
  description?: React.ReactNode
  children: React.ReactNode
  /** Zusätzliche Klassen für den Content-Container (Dialog/Drawer) */
  contentClassName?: string
  /** Für komplexe Layouts: kein Standard-Padding, Header mit Border */
  noPadding?: boolean
  /** Komplett eigenes Layout – Kinder werden direkt gerendert, kein Header/Scroll-Wrapper */
  customContent?: boolean
  /** Schließen-Button (X) oben rechts ausblenden – z. B. wenn unten ein Abbrechen-Button existiert */
  hideCloseButton?: boolean
  /**
   * Zurück-Taste am Smartphone: `true` zurückgeben, wenn innerhalb des Dialogs zurückgegangen wurde
   * (z. B. vom Bereich zur Übersicht). Dann bleibt er offen. `animiert`: Der Browser hat dabei schon
   * selbst einen Übergang gezeigt.
   */
  onZurueck?: (animiert?: boolean) => boolean
  /**
   * Innerhalb des Dialogs geht es gerade zurück. Die Zurück-Geste läuft dann über einen `CloseWatcher`
   * statt über den Verlauf, sonst zeigt der Browser dabei seine Animation für einen Seitenwechsel.
   */
  zurueckMoeglich?: boolean
}

/**
 * Responsive Modal: Drawer auf Smartphone (<640px), Dialog auf Desktop.
 * Für Neu- und Bearbeiten-Formulare optimiert.
 */
const OPEN_GRACE_MS = 350

export function ResponsiveModal({
  open,
  onOpenChange,
  title = '',
  titleAside,
  description,
  children,
  contentClassName,
  noPadding,
  customContent = false,
  hideCloseButton = false,
  onZurueck,
  zurueckMoeglich = false,
}: ResponsiveModalProps) {
  const isMobile = useIsMobile()
  const openedAtRef = React.useRef<number>(0)
  const onOpenChangeRef = React.useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange
  const onZurueckRef = React.useRef(onZurueck)
  onZurueckRef.current = onZurueck

  const drawerRef = React.useRef<HTMLDivElement>(null)
  const openRef = React.useRef(open)
  openRef.current = open

  if (open && isMobile) {
    openedAtRef.current = Date.now()
  }

  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && isMobile && open) {
        const elapsed = Date.now() - openedAtRef.current
        if (elapsed < OPEN_GRACE_MS) return
      }
      onOpenChange(nextOpen)
      // Bleibt der Drawer trotz Wischen offen (z. B. Rückfrage), rutscht er an seinen Platz zurück
      if (!nextOpen && isMobile) {
        window.setTimeout(() => {
          if (openRef.current && drawerRef.current) drawerRef.current.style.transform = 'translate3d(0, 0, 0)'
        }, 50)
      }
    },
    [onOpenChange, isMobile, open]
  )

  // Smartphone Zurück-Button: nur der zuletzt geöffnete Drawer schließt (Stack für verschachtelte Drawer).
  // Beim manuellen Schließen (Wischen/X) muss der pushState-Eintrag per history.back() wieder weg,
  // sonst bleibt ein „leerer“ History-Schritt und Zurück braucht zwei Taps.
  React.useEffect(() => {
    if (!open || !isMobile || typeof window === 'undefined') return

    const drawerId = ++drawerHistoryIdSeq
    const eintrag: DrawerEintrag = {
      close: () => onOpenChangeRef.current(false),
      zurueck: (animiert) => onZurueckRef.current?.(animiert) ?? false,
      verlauf: () => {
        const prev =
          typeof window.history.state === 'object' && window.history.state != null
            ? window.history.state
            : {}
        window.history.pushState({ ...prev, [DRAWER_STATE_KEY]: drawerId }, '')
      },
    }
    drawerCloseStack.push(eintrag)
    ensureGlobalPopstateListener()
    eintrag.verlauf()

    return () => {
      const idx = drawerCloseStack.indexOf(eintrag)
      // Bereits per Zurück geschlossen: popstate hat uns aus dem Stack genommen und History ist schon zurück.
      if (idx === -1) return

      drawerCloseStack.splice(idx, 1)

      const histState = window.history.state as Record<string, unknown> | null
      if (histState?.[DRAWER_STATE_KEY] === drawerId) {
        ignoreNextPopState = true
        window.history.back()
      }
    }
  }, [open, isMobile])

  // Ohne CloseWatcher bleibt es beim Verlaufseintrag oben.
  React.useEffect(() => {
    if (!open || !isMobile || !zurueckMoeglich) return
    let watcher: CloseWatcherLike | null = null
    let beendet = false
    const starte = () => {
      watcher = neuerCloseWatcher()
      watcher?.addEventListener('close', () => {
        // Liegt inzwischen ein anderer Drawer oben, gilt die Geste ihm
        const oben = drawerCloseStack[drawerCloseStack.length - 1]
        if (oben && !oben.zurueck()) oben.close()
        // Ein CloseWatcher gilt nur einmal; verlässt die Geste den Bereich, räumt der Effekt ihn weg
        if (!beendet) starte()
      })
    }
    starte()
    return () => {
      beendet = true
      watcher?.destroy()
    }
  }, [open, isMobile, zurueckMoeglich])

  if (customContent) {
    const accessibleTitle = title || 'Dialog'
    if (isMobile) {
      return (
        <Drawer open={open} onOpenChange={handleOpenChange} repositionInputs={false}>
          <DrawerContent ref={drawerRef} className={cn('max-h-[90dvh] flex flex-col p-0', contentClassName)}>
            <DrawerTitle className="sr-only">{accessibleTitle}</DrawerTitle>
            {children}
          </DrawerContent>
        </Drawer>
      )
    }
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className={cn('p-0', contentClassName)} hideCloseButton={hideCloseButton}>
          <DialogTitle className="sr-only">{accessibleTitle}</DialogTitle>
          {children}
        </DialogContent>
      </Dialog>
    )
  }

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={handleOpenChange} repositionInputs={false}>
        <DrawerContent
          ref={drawerRef}
          className={cn(
            'max-h-[90dvh] flex flex-col w-full max-w-[100vw]',
            noPadding ? 'p-0' : 'p-0',
            contentClassName
          )}
        >
          <DrawerHeader className="px-6 pt-6 pb-0 text-left">
            <DrawerTitle className="flex items-baseline justify-between gap-3 text-left pr-2">
              <span>{title}</span>
              {titleAside}
            </DrawerTitle>
            {description && (
              <DrawerDescription className="text-left">{description}</DrawerDescription>
            )}
          </DrawerHeader>
          <div
            className={cn(
              'flex-1 overflow-y-auto min-h-0 overscroll-y-none',
              !noPadding && 'px-6 pt-4 pb-6'
            )}
          >
            {children}
          </div>
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className={cn(noPadding && 'p-0', contentClassName)}>
        <DialogHeader className={noPadding ? 'px-6 pt-6' : undefined}>
          <DialogTitle className="flex items-baseline justify-between gap-3 pr-8">
            <span>{title}</span>
            {titleAside}
          </DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}
