'use client'

import { useEffect, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Search, Users, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { Mitreisender } from '@/lib/db/types'
import { buildPackProfileGroups } from '@/lib/pack-profile-groups'
import { PackProfilePersonGroups } from '@/components/pack-profile-person-groups'
import type { Packstaende } from '@/components/packing-list/packstand'
import type { PauschalGruppenFilter } from '@/lib/pauschal-gruppen'
import {
  formatPacklistDate,
  type PacklistHideReason,
  type PacklistSearchHit,
} from '@/lib/packlist-visibility'

export interface PackingSettingsCardsProps {
  /** Alle Mitreisenden am Urlaub (für Gruppierung) */
  vacationMitreisende: Mitreisender[]
  ownGruppeId: string | null
  selectedProfile: string | null
  onProfileChange: (profileId: string | null) => void
  hidePackedItems: boolean
  onHidePackedChange: (hide: boolean) => void
  listDisplayMode: 'alles' | 'packliste'
  onListDisplayModeChange: (mode: 'alles' | 'packliste') => void
  /** False für Kinder: Übersicht-Option ausblenden */
  showAlleOption?: boolean
  /** Untertitel für Übersicht (z. B. nur eigene Gruppe) */
  alleOptionHint?: string
  profilesLoading?: boolean
  /** Gepackt / gesamt für „Alle“ und je Person */
  packstaende?: Packstaende
  /** Mehrgruppen-Urlaub: Filter für pauschale Einträge */
  showPauschalGruppenFilter?: boolean
  pauschalGruppenFilter?: PauschalGruppenFilter
  onPauschalGruppenFilterChange?: (filter: PauschalGruppenFilter) => void
  unassignedPauschalCount?: number
  /** Packlisten-Suche (session-lokal) */
  searchQuery?: string
  onSearchQueryChange?: (query: string) => void
  searchHits?: PacklistSearchHit[]
  onSearchHitSelect?: (hit: PacklistSearchHit) => void
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mb-1.5 text-[13px] font-medium text-muted-foreground">{children}</div>
  )
}

function Karte({ titel, children }: { titel: string; children: React.ReactNode }) {
  return (
    <section
      aria-label={titel}
      className="space-y-3.5 rounded-xl border border-subtle bg-card p-3.5 shadow-sm"
    >
      <h2 className="text-base font-bold text-brand-heading">{titel}</h2>
      {children}
    </section>
  )
}

/** „Alle“ als eigene Kachel: eckiges Symbol und Balken statt Avatar – kein Profil einer Person */
function AlleKachel({
  selected,
  hint,
  stand,
  onSelect,
}: {
  selected: boolean
  hint: string
  stand?: Packstaende['alle']
  onSelect: () => void
}) {
  const t = useTranslations('packliste.profile')
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        'w-full rounded-xl border p-3 text-left transition-colors',
        selected
          ? 'border-primary bg-primary text-white dark:border-[hsl(var(--brand-green-heading))]'
          : 'border-subtle bg-muted/50 hover:bg-muted'
      )}
    >
      <span className="flex items-center gap-3">
        <span
          aria-hidden
          className={cn(
            'flex h-11 w-11 shrink-0 items-center justify-center rounded-lg',
            selected ? 'bg-white text-primary' : 'bg-primary text-white'
          )}
        >
          <Users className="h-6 w-6" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{t('all')}</span>
          <span className={cn('block text-[13px]', selected ? 'text-white/85' : 'text-muted-foreground')}>
            {hint}
          </span>
        </span>
        {selected && <Check className="h-5 w-5 shrink-0" aria-hidden />}
      </span>
      {stand && stand.gesamt > 0 && (
        <span className="mt-2.5 flex items-center gap-2.5">
          <span
            aria-hidden
            className={cn('h-1.5 flex-1 overflow-hidden rounded-full', selected ? 'bg-white/25' : 'bg-foreground/15')}
          >
            <span
              className={cn(
                'block h-full rounded-full',
                selected ? 'bg-white' : 'bg-[hsl(var(--brand-green-heading))]'
              )}
              style={{ width: `${Math.round((stand.gepackt / stand.gesamt) * 100)}%` }}
            />
          </span>
          <span className={cn('text-[13px] tabular-nums', selected ? 'text-white/85' : 'text-muted-foreground')}>
            {t('packstand', stand)}
          </span>
        </span>
      )}
    </button>
  )
}

function SegmentToggle({
  options,
  multiline = false,
}: {
  options: Array<{
    id: string
    label: string
    active: boolean
    onClick: () => void
  }>
  /** Zweizeiliger Labeltext bei fester Button-Höhe (z. B. Pauschal-Filter) */
  multiline?: boolean
}) {
  return (
    <div className="segment-toggle-track">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.active}
          onClick={option.onClick}
          className={cn(
            'flex-1 min-w-0 px-1 transition-colors flex items-center justify-center',
            multiline ? 'h-10 py-0 text-[11px] leading-[1.15] font-medium' : 'py-2.5 text-sm font-medium',
            option.active
              ? 'bg-card text-brand-heading shadow-sm rounded-md'
              : 'text-muted-foreground hover:text-foreground'
          )}
        >
          <span
            className={cn(
              'block w-full text-center',
              multiline ? 'line-clamp-2 break-words [overflow-wrap:anywhere]' : 'truncate'
            )}
          >
            {option.label}
          </span>
        </button>
      ))}
    </div>
  )
}

function primaryHideReason(hit: PacklistSearchHit): PacklistHideReason | null {
  if (hit.hideReasons.includes('dauerausstattung')) return 'dauerausstattung'
  if (hit.hideReasons.includes('abreisetag')) return 'abreisetag'
  if (hit.hideReasons.includes('gepackt')) return 'gepackt'
  return null
}

/** Karten „Packprofil“ und „Ansicht“ – am PC neben der Liste, darunter in der Schublade */
export function PackingSettingsCards({
  vacationMitreisende,
  ownGruppeId,
  selectedProfile,
  onProfileChange,
  hidePackedItems,
  onHidePackedChange,
  listDisplayMode,
  onListDisplayModeChange,
  showAlleOption = true,
  alleOptionHint,
  profilesLoading = false,
  packstaende,
  showPauschalGruppenFilter = false,
  pauschalGruppenFilter = 'alle',
  onPauschalGruppenFilterChange,
  unassignedPauschalCount = 0,
  searchQuery = '',
  onSearchQueryChange,
  searchHits = [],
  onSearchHitSelect,
}: PackingSettingsCardsProps) {
  const t = useTranslations('packliste.sidebar')
  const tc = useTranslations('common')
  const tp = useTranslations('packliste.profile')
  const tb = useTranslations('packliste.pauschalBadge')
  const { ownGroup, otherGroups } = useMemo(
    () => buildPackProfileGroups(vacationMitreisende, ownGruppeId),
    [vacationMitreisende, ownGruppeId]
  )

  const showUnassignedFilter = unassignedPauschalCount > 0
  const searchActive = searchQuery.trim().length >= 1

  const pauschalHelpText =
    pauschalGruppenFilter === 'alle'
      ? t('pauschalHelp.alle')
      : pauschalGruppenFilter === 'eigene'
        ? t('pauschalHelp.eigene')
        : unassignedPauschalCount > 0
          ? t('pauschalHelp.offen', { count: unassignedPauschalCount })
          : t('pauschalHelp.keineOffen')

  const handleRevealForHit = (hit: PacklistSearchHit, reason: PacklistHideReason) => {
    if (reason === 'dauerausstattung') {
      onListDisplayModeChange('alles')
    } else if (reason === 'gepackt') {
      onHidePackedChange(false)
    }
  }

  return (
    <div className="space-y-4">
      <Karte titel={t('title')}>
        {showAlleOption && (
          <AlleKachel
            selected={selectedProfile === null}
            hint={alleOptionHint ?? t('overview')}
            stand={packstaende?.alle}
            onSelect={() => onProfileChange(null)}
          />
        )}

        {profilesLoading && vacationMitreisende.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-2">
            {t('profilesLoading')}
          </p>
        )}

        {vacationMitreisende.length > 0 && (
          <PackProfilePersonGroups
            ownGroup={ownGroup}
            otherGroups={otherGroups}
            selectedProfile={selectedProfile}
            onProfileSelect={onProfileChange}
            packstaende={packstaende?.personen}
          />
        )}
      </Karte>

      <Karte titel={t('view')}>
        {onSearchQueryChange && (
          <div>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                placeholder={tc('searchItem')}
                aria-label={tc('searchItem')}
                className="pl-8 pr-8 h-9 bg-card"
                autoComplete="off"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSearchQueryChange('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label={tc('clearSearch')}
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {searchActive && (
              <div className="mt-2 rounded-lg border border-border/80 bg-card overflow-hidden">
                {searchHits.length === 0 ? (
                  <p className="px-3 py-2.5 text-xs text-muted-foreground">
                    {t('noHit')}
                  </p>
                ) : (
                  <ul className="max-h-56 overflow-y-auto divide-y divide-border/60">
                    {searchHits.map((hit) => {
                      const reason = primaryHideReason(hit)
                      return (
                        <li key={hit.id} className="px-3 py-2.5">
                          {hit.visible ? (
                            <button
                              type="button"
                              className="w-full text-left"
                              onClick={() => onSearchHitSelect?.(hit)}
                            >
                              <div className="text-sm font-medium text-foreground truncate">
                                {hit.was}
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5">
                                {t('visible', { kategorie: hit.kategorie })}
                              </div>
                            </button>
                          ) : (
                            <div>
                              <div className="text-sm font-medium text-foreground truncate">
                                {hit.was}
                              </div>
                              <div className="text-xs text-muted-foreground mt-0.5">
                                {t('hidden')}
                                {t('hiddenDetail', {
                                  detail: reason ? t(`hideReason.${reason}`) : hit.kategorie,
                                })}
                              </div>
                              {reason === 'abreisetag' && (
                                <p className="text-xs text-muted-foreground mt-1 leading-tight">
                                  {hit.abreiseDatumYmd
                                    ? t('abreiseAm', { date: formatPacklistDate(hit.abreiseDatumYmd) })
                                    : t('hideReason.abreisetag')}
                                </p>
                              )}
                              {(reason === 'dauerausstattung' || reason === 'gepackt') && (
                                <button
                                  type="button"
                                  className="mt-1 text-xs font-medium text-[rgb(230,126,34)] underline underline-offset-2 hover:no-underline"
                                  onClick={() => handleRevealForHit(hit, reason)}
                                >
                                  {reason === 'dauerausstattung'
                                    ? t('showDauer')
                                    : t('showPacked')}
                                </button>
                              )}
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}

        {showPauschalGruppenFilter && onPauschalGruppenFilterChange && (
          <div>
            <SectionLabel>{t('gemeinsameEintraege')}</SectionLabel>
            <SegmentToggle
              multiline
              options={[
                {
                  id: 'alle',
                  label: tb('alleHaushalte'),
                  active: pauschalGruppenFilter === 'alle',
                  onClick: () => onPauschalGruppenFilterChange('alle'),
                },
                {
                  id: 'eigene',
                  label: tp('ownGroup'),
                  active: pauschalGruppenFilter === 'eigene',
                  onClick: () => onPauschalGruppenFilterChange('eigene'),
                },
                ...(showUnassignedFilter
                  ? [
                      {
                        id: 'offen',
                        label: t('unassigned', { count: unassignedPauschalCount }),
                        active: pauschalGruppenFilter === 'offen',
                        onClick: () => onPauschalGruppenFilterChange('offen'),
                      },
                    ]
                  : []),
              ]}
            />
            <p className="text-xs text-muted-foreground mt-1.5 leading-tight">
              {pauschalHelpText}
            </p>
          </div>
        )}

        <div>
          <SectionLabel>{t('dauerausstattung')}</SectionLabel>
          <SegmentToggle
            options={[
              {
                id: 'show-dauer',
                label: t('show'),
                active: listDisplayMode === 'alles',
                onClick: () => onListDisplayModeChange('alles'),
              },
              {
                id: 'hide-dauer',
                label: t('hide'),
                active: listDisplayMode === 'packliste',
                onClick: () => onListDisplayModeChange('packliste'),
              },
            ]}
          />
          {listDisplayMode === 'packliste' && (
            <p className="text-xs text-muted-foreground mt-1.5 leading-tight">
              {t('abreiseHint')}
            </p>
          )}
        </div>

        <div>
          <SectionLabel>{t('gepacktes')}</SectionLabel>
          <SegmentToggle
            options={[
              {
                id: 'show-packed',
                label: t('show'),
                active: !hidePackedItems,
                onClick: () => onHidePackedChange(false),
              },
              {
                id: 'hide-packed',
                label: t('hide'),
                active: hidePackedItems,
                onClick: () => onHidePackedChange(true),
              },
            ]}
          />
        </div>
      </Karte>
    </div>
  )
}

/** Schublade von rechts mit denselben Karten; ab `xl` stehen sie fest neben der Liste. */
export function PackingSettingsSidebar({
  isOpen,
  onClose,
  ...karten
}: PackingSettingsCardsProps & { isOpen: boolean; onClose: () => void }) {
  const t = useTranslations('packliste.sidebar')
  const tc = useTranslations('common')

  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  return (
    <div className="xl:hidden">
      {isOpen && <div className="fixed inset-0 z-40 bg-black/50" onClick={onClose} />}

      {/* inset-y-0 statt h-screen: 100vh reicht in Chrome (Android) mit unten liegender Adressleiste
          unter die Leiste – der letzte Filter war dann nicht erreichbar. Wie NavigationSidebar.
          invisible: geschlossen nicht per Tastatur oder Screenreader erreichbar. */}
      <aside
        aria-label={t('drawerTitle')}
        className={cn(
          'fixed inset-y-0 right-0 z-50 flex w-[21rem] max-w-[calc(100vw-3rem)] flex-col bg-background shadow-xl',
          'transition-[transform,visibility] duration-300 ease-in-out motion-reduce:transition-none',
          'pb-[env(safe-area-inset-bottom)]',
          isOpen ? 'translate-x-0' : 'invisible translate-x-full'
        )}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 bg-card py-3 pl-4 pr-2 shadow">
          <p className="text-lg font-bold text-brand-heading">{t('drawerTitle')}</p>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label={tc('close')}>
            <X className="h-5 w-5" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          <PackingSettingsCards {...karten} />
        </div>
      </aside>
    </div>
  )
}
