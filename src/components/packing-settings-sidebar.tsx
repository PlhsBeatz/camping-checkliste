'use client'

import { useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'
import type { Mitreisender } from '@/lib/db/types'
import { buildPackProfileGroups } from '@/lib/pack-profile-groups'
import { PackProfilePersonGroups } from '@/components/pack-profile-person-groups'
import type { PauschalGruppenFilter } from '@/lib/pauschal-gruppen'
import {
  formatPacklistDate,
  type PacklistHideReason,
  type PacklistSearchHit,
} from '@/lib/packlist-visibility'

interface PackingSettingsSidebarProps {
  isOpen: boolean
  onClose: () => void
  /** Am Desktop (lg+) dauerhaft sichtbar – wie die linke Navigation */
  pinnedOnDesktop?: boolean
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
    <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-2">
      {children}
    </div>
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

export function PackingSettingsSidebar({
  isOpen,
  onClose,
  pinnedOnDesktop = false,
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
  showPauschalGruppenFilter = false,
  pauschalGruppenFilter = 'alle',
  onPauschalGruppenFilterChange,
  unassignedPauschalCount = 0,
  searchQuery = '',
  onSearchQueryChange,
  searchHits = [],
  onSearchHitSelect,
}: PackingSettingsSidebarProps) {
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
    <>
      {/* Overlay nur mobil – am PC ist die Sidebar dauerhaft sichtbar */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={onClose}
        />
      )}

      {/* inset-y-0 statt h-screen: 100vh reicht in Chrome (Android) mit unten liegender Adressleiste
          unter die Leiste – der letzte Filter war dann nicht erreichbar. Wie NavigationSidebar. */}
      <aside
        className={cn(
          'fixed inset-y-0 right-0 w-80 bg-card z-50 transform transition-transform duration-300 ease-in-out flex flex-col shadow-xl lg:shadow-none lg:border-l lg:border-border',
          'pb-[env(safe-area-inset-bottom)]',
          isOpen
            ? 'translate-x-0'
            : pinnedOnDesktop
              ? 'translate-x-full lg:translate-x-0'
              : 'translate-x-full'
        )}
      >
        <div className="p-6 bg-primary text-white flex-shrink-0">
          <div className="flex items-start justify-between mb-3">
            <h2 className="text-lg font-bold">{t('title')}</h2>
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className={cn(
                'text-white hover:bg-white/20 -mr-2',
                pinnedOnDesktop && 'lg:hidden'
              )}
              aria-label={tc('close')}
            >
              <X className="h-5 w-5" />
            </Button>
          </div>
        </div>

        <ScrollArea type="scroll" className="flex-1 min-h-0 bg-card pack-settings-sidebar-scroll">
          <div className="p-6 space-y-6 overscroll-contain">
            <div className="space-y-4">
              {showAlleOption && (
                <button
                  type="button"
                  onClick={() => onProfileChange(null)}
                  className={cn(
                    'w-full p-4 rounded-xl border-2 transition-all',
                    selectedProfile === null
                      ? 'border-primary bg-primary/5 dark:bg-primary/15'
                      : 'border-border hover:border-muted-foreground/40'
                  )}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0 bg-primary text-white"
                    >
                      <span className="material-icons">{'groups'}</span>
                    </div>
                    <div className="text-left">
                      <div className="font-semibold text-foreground">{t('overview')}</div>
                      <div className="text-xs text-muted-foreground tracking-wide">
                        {alleOptionHint ?? t('overview')}
                      </div>
                    </div>
                  </div>
                </button>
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
                />
              )}
            </div>

            <div className="mt-6 pt-5 border-t-2 border-border/80 space-y-4 rounded-lg bg-muted/20 px-3 pb-3 -mx-1 dark:bg-muted/10">
              <SectionLabel>{t('view')}</SectionLabel>

              {onSearchQueryChange && (
                <div>
                  <SectionLabel>{t('search')}</SectionLabel>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => onSearchQueryChange(e.target.value)}
                      placeholder={tc('searchItem')}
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
                  <p className="text-xs text-muted-foreground mt-1.5 min-h-[2.5rem] leading-tight">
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
            </div>
          </div>
        </ScrollArea>
      </aside>

      <link
        href="https://fonts.googleapis.com/icon?family=Material+Icons"
        rel="stylesheet"
      />
    </>
  )
}
