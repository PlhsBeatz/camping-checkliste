'use client'

/**
 * Personen-Badges einer Packlisten-Zeile im Profil „Alle“: ein Tipp hakt die Person ab,
 * ein Tipp auf eine Vormerkung bestätigt sie.
 */
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { UserCheck } from 'lucide-react'
import type { PackingItem } from '@/lib/db/types'
import { Haken } from '@/components/haken'
import { cn, getInitials } from '@/lib/utils'

type Person = NonNullable<PackingItem['mitreisende']>[number]

export function PersonenBadges({
  was,
  personen,
  farben,
  namen,
  kannBestaetigen,
  gesperrt,
  fremdGeaendert,
  onToggle,
  className,
}: {
  was: string
  personen: Person[]
  /** Avatar-Farben je Person wie im Packprofil */
  farben?: Map<string, { backgroundColor: string; color: string }>
  /** Alle Namen, damit Kürzel eindeutig bleiben */
  namen: string[]
  kannBestaetigen: boolean
  /** Mehrfachauswahl: Der Tipp gehört der Zeile */
  gesperrt: boolean
  /** Personen, deren Packstand gerade ein anderes Gerät geändert hat */
  fremdGeaendert?: ReadonlySet<string>
  onToggle: (person: Person) => void
  className?: string
}) {
  const t = useTranslations('packliste.item')
  return (
    <div data-personen-badges className={className}>
      <div role="group" aria-label={t('packedPerPerson')} className="flex flex-wrap gap-1 lg:max-w-52 lg:justify-end">
        {personen.map((m) => {
          const vorgemerkt = !!m.gepackt_vorgemerkt && !m.gepackt
          const status = m.gepackt
            ? 'personPacked'
            : !vorgemerkt
              ? 'personOpen'
              : kannBestaetigen
                ? 'personToConfirm'
                : 'personVorgemerkt'
          return (
            <button
              key={m.mitreisender_id}
              type="button"
              aria-pressed={m.gepackt || vorgemerkt}
              aria-disabled={gesperrt || undefined}
              tabIndex={gesperrt ? -1 : undefined}
              aria-label={t(status, { item: was, name: m.mitreisender_name })}
              title={m.mitreisender_name}
              onClick={gesperrt ? undefined : () => onToggle(m)}
              className="group flex h-[46px] w-12 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <BadgeKreis
                kuerzel={getInitials(m.mitreisender_name, namen)}
                stand={m.gepackt ? 'gepackt' : vorgemerkt ? 'vorgemerkt' : 'offen'}
                farbe={farben?.get(m.mitreisender_id)}
                fremd={!!fremdGeaendert?.has(m.mitreisender_id)}
              />
            </button>
          )
        })}
      </div>
    </div>
  )
}

type BadgeStand = 'offen' | 'vorgemerkt' | 'gepackt'

/** Beim Abhaken füllt sich der Kreis von der Mitte aus mit der Farbe der Person, beim Zurücknehmen umgekehrt. */
function BadgeKreis({
  kuerzel,
  stand,
  farbe,
  fremd,
}: {
  kuerzel: string
  stand: BadgeStand
  farbe?: { backgroundColor: string; color: string }
  fremd: boolean
}) {
  // Nur Wechsel zwischen offen und gepackt sind animiert, nicht das Laden und nicht Vormerkungen
  const [verlauf, setVerlauf] = useState({ stand, animiert: false })
  if (verlauf.stand !== stand) {
    setVerlauf({ stand, animiert: stand !== 'vorgemerkt' && verlauf.stand !== 'vorgemerkt' })
  }
  const { animiert } = verlauf
  const gepackt = stand === 'gepackt'
  return (
    <span
      data-fremd={fremd || undefined}
      className={cn(
        'relative flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-semibold transition-transform group-active:scale-90 motion-reduce:transition-none',
        gepackt
          ? 'border-transparent'
          : stand === 'vorgemerkt'
            ? 'border-[rgb(230,126,34)] bg-[rgb(230,126,34)]/10 text-amber-800 dark:text-amber-300'
            : 'border-gray-300 text-muted-foreground group-hover:border-primary dark:border-gray-500',
        fremd && 'motion-safe:animate-badge-fremd motion-reduce:ring-2 motion-reduce:ring-brand-green-heading'
      )}
      style={gepackt && farbe ? { color: farbe.color } : undefined}
    >
      <span
        aria-hidden
        className={cn(
          'absolute -inset-0.5 rounded-full',
          animiert && 'motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out',
          gepackt ? 'scale-100' : 'scale-0'
        )}
        style={{ backgroundColor: farbe?.backgroundColor }}
      />
      <span className="relative">{kuerzel}</span>
      {stand !== 'offen' && (
        <span
          className={cn(
            'absolute -bottom-1.5 -right-2 flex h-[18px] w-[18px] items-center justify-center rounded-full border-2 border-card text-white',
            gepackt ? 'bg-primary' : 'bg-[rgb(184,92,15)]',
            animiert && 'motion-safe:animate-fertig'
          )}
        >
          {gepackt ? (
            <Haken
              className="h-2.5 w-2.5"
              strokeWidth={3.5}
              strichKlassen={cn(animiert && 'motion-safe:animate-haken-zeichnen')}
            />
          ) : (
            <UserCheck className="h-2.5 w-2.5" strokeWidth={2.5} />
          )}
        </span>
      )}
    </span>
  )
}
