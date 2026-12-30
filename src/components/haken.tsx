import { cn } from '@/lib/utils'

/**
 * Haken, dessen Strich sich zeichnen lässt: `pathLength={1}` macht die Strichlänge unabhängig
 * von der Größe, `stroke-dashoffset` 1 → 0 zeichnet ihn von links nach rechts.
 */
export function Haken({
  className,
  strichKlassen,
  strokeWidth = 2.5,
}: {
  className?: string
  strichKlassen?: string
  strokeWidth?: number
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden
    >
      <path d="m4 12 5 5L20 6" pathLength={1} className={cn('[stroke-dasharray:1]', strichKlassen)} />
    </svg>
  )
}
