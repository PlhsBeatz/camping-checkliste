'use client'

import { CampingAppIcon } from './camping-app-icon'
import { formatAppVersionLabel } from '@/lib/app-version'

interface AppLogoProps {
  /** Wenn true, wird die App-Version angezeigt */
  showVersion?: boolean
  /** Untertitel unter dem Logo (z.B. "Deine Packliste" in der Sidebar) – ersetzt Versionsanzeige */
  bottomText?: string
  /** Größe: compact (8x8 Icon), default (11x11 Icon) */
  size?: 'compact' | 'default'
  /** Layout: inline (Sidebar), centered (Auth-Seiten mit Icon über Text) */
  variant?: 'inline' | 'centered'
  /** Zusätzliche Beschriftung unter dem Logo (z.B. "Anmelden") */
  subtitle?: React.ReactNode
  className?: string
}

/**
 * Einheitliches CampCheck-Logo – wie in der Navigation-Sidebar.
 * Wird an allen Stellen der App verwendet (Sidebar, Login, Bootstrap, etc.).
 */
export function AppLogo({
  showVersion = false,
  bottomText,
  size = 'compact',
  variant = 'inline',
  subtitle,
  className = '',
}: AppLogoProps) {
  const isCompact = size === 'compact'
  const iconSize = isCompact ? 'w-8 h-8' : 'w-11 h-11'
  const boxSize = isCompact ? 'w-10 h-10' : 'w-14 h-14'
  const borderRadius = isCompact ? 'rounded-lg' : 'rounded-xl'

  const iconBox = (
    <div
      className={`${boxSize} ${borderRadius} bg-primary flex items-center justify-center flex-shrink-0`}
    >
      <CampingAppIcon className={iconSize} />
    </div>
  )

  const titleColor =
    variant === 'centered' ? 'text-brand-heading' : 'text-white'

  const textBlock = (
    <div className={variant === 'centered' ? 'text-center' : ''}>
      <h1
        className={`${isCompact ? 'text-xl' : 'text-2xl'} font-bold ${titleColor} leading-tight`}
      >
        {/* Markenname – wird nicht übersetzt */}
        {'CampCheck'}
      </h1>
      {bottomText && (
        <p className="text-xs text-white/70">{bottomText}</p>
      )}
      {showVersion && !bottomText && (
        <p className="text-xs text-white/70">{formatAppVersionLabel()}</p>
      )}
      {subtitle && (
        <p className="text-sm text-gray-600 mt-1">{subtitle}</p>
      )}
    </div>
  )

  if (variant === 'centered') {
    return (
      <div className={`flex flex-col items-center gap-3 ${className}`}>
        {iconBox}
        {textBlock}
      </div>
    )
  }

  return (
    <div className={`flex items-center gap-3 ${className}`}>
      {iconBox}
      {textBlock}
    </div>
  )
}

