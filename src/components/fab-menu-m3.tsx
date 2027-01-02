'use client'

import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { RAHMEN_FAB, useImSeitenrahmen } from '@/components/page-shell'
import { cn } from '@/lib/utils'

/**
 * Vertikales FAB-Menü nach Material Design 3 (Speed-Dial / FAB menu):
 * Primär-FAB 56×56, darüber zusammenhängende Pill-Buttons (Text + Icon),
 * Scrim beim Öffnen, Schließen per Scrim-Tap oder X-Icon.
 * @see https://m3.material.io/components/fab-menu/overview
 */
export type FabMenuM3Action = {
  id: string
  label: string
  icon: ReactNode
  onSelect: () => void
  disabled?: boolean
  disabledHint?: string
}

export type FabMenuM3Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  actions: FabMenuM3Action[]
  /** Kurzbeschreibung des Menüs (z. B. „Neue Kategorie oder Label“) */
  ariaLabel: string
  className?: string
}

export function FabMenuM3({ open, onOpenChange, actions, ariaLabel, className }: FabMenuM3Props) {
  const tc = useTranslations('common')
  const imRahmen = useImSeitenrahmen()
  const menuId = `fab-menu-${useId().replace(/:/g, '_')}`
  const fabRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onOpenChange(false)
        fabRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  return (
    <>
      {open ? (
        <button
          type="button"
          tabIndex={-1}
          data-rahmenlos
          className="fixed inset-0 z-20 cursor-default bg-black/[0.32] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"
          aria-hidden
          onClick={() => onOpenChange(false)}
        />
      ) : null}

      <div
        data-rahmenlos
        className={cn(
          'pointer-events-none fixed bottom-6 right-6 z-30 flex flex-col-reverse items-end gap-4',
          imRahmen && RAHMEN_FAB,
          className
        )}
      >
        <button
          ref={fabRef}
          type="button"
          data-unten-belegt
          aria-expanded={open}
          aria-haspopup="menu"
          aria-controls={open ? menuId : undefined}
          aria-label={open ? tc('closeMenu') : ariaLabel}
          onClick={() => onOpenChange(!open)}
          className={cn(
            'pointer-events-auto flex h-14 min-h-14 w-14 min-w-14 items-center justify-center rounded-full text-white',
            'shadow-[0_4px_8px_3px_rgba(0,0,0,0.15),0_1px_3px_rgba(0,0,0,0.3)]',
            'bg-primary transition-[box-shadow,transform] duration-200 ease-out motion-reduce:transition-none',
            'hover:shadow-[0_6px_10px_4px_rgba(0,0,0,0.15),0_2px_3px_rgba(0,0,0,0.3)]',
            'active:scale-[0.96] active:shadow-[0_2px_6px_2px_rgba(0,0,0,0.15),0_1px_2px_rgba(0,0,0,0.3)]',
            'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
          )}
        >
          {/* Dreht sich zum X */}
          <Plus
            className={cn('h-6 w-6 transition-transform duration-200 ease-out', open && 'rotate-45')}
            strokeWidth={2.5}
            aria-hidden
          />
        </button>

        {open ? (
          <div
            id={menuId}
            role="menu"
            aria-label={ariaLabel}
            className="pointer-events-auto flex flex-col-reverse items-end gap-4"
          >
            {actions.map((action, index) => (
              <div
                key={action.id}
                className={cn(
                  'motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:slide-in-from-bottom-2',
                  'duration-200'
                )}
                style={{
                  animationDelay: `${index * 50}ms`,
                  animationFillMode: 'backwards',
                }}
              >
                <button
                  type="button"
                  role="menuitem"
                  disabled={action.disabled}
                  aria-disabled={action.disabled}
                  aria-describedby={
                    action.disabled && action.disabledHint ? `${menuId}-${action.id}-hint` : undefined
                  }
                  onClick={() => {
                    if (action.disabled) return
                    onOpenChange(false)
                    action.onSelect()
                  }}
                  className={cn(
                    'flex max-w-[min(90vw,18rem)] flex-row items-stretch gap-0 overflow-hidden rounded-full border border-black/[0.08]',
                    'bg-card text-left text-brand-heading shadow-[0_3px_4px_0_rgba(0,0,0,0.15),0_1px_3px_0_rgba(0,0,0,0.3)]',
                    'transition-[box-shadow,transform,background-color] duration-200 ease-out motion-reduce:transition-none',
                    'hover:bg-neutral-50 dark:hover:bg-muted hover:shadow-[0_4px_8px_3px_rgba(0,0,0,0.12)]',
                    'active:scale-[0.98]',
                    'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                    'disabled:pointer-events-none disabled:opacity-[0.38]'
                  )}
                >
                  <span
                    className={cn(
                      'flex min-w-0 flex-1 select-none items-center px-4 py-2.5 text-sm font-medium leading-5 tracking-[0.00625em]',
                      action.disabled && 'text-muted-foreground'
                    )}
                  >
                    {action.label}
                  </span>
                  <span
                    className="flex w-10 min-w-10 shrink-0 items-center justify-center border-l border-black/[0.06] dark:border-white/10 bg-primary/10 text-brand-heading"
                    aria-hidden
                  >
                    <span className="flex h-6 w-6 items-center justify-center [&>svg]:h-[22px] [&>svg]:w-[22px]">
                      {action.icon}
                    </span>
                  </span>
                </button>
                {action.disabled && action.disabledHint ? (
                  <span id={`${menuId}-${action.id}-hint`} className="sr-only">
                    {action.disabledHint}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </>
  )
}
