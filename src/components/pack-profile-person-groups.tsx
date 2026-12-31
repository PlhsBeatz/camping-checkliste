'use client'

import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import { Aufklappen } from '@/components/aufklappen'
import { cn, getInitials } from '@/lib/utils'
import { getMitreisenderAvatarStyle } from '@/lib/user-colors'
import type { Mitreisender } from '@/lib/db/types'
import type { PackProfileGroup } from '@/lib/pack-profile-groups'
import type { Packstand } from '@/components/packing-list/packstand'

/** Eine Person als Zeile: Avatar, Name, Packstand; gewählt als grüne Fläche mit Haken */
function ProfilZeile({
  person,
  index,
  travelerNames,
  selected,
  stand,
  onSelect,
}: {
  person: Mitreisender
  index: number
  travelerNames: string[]
  selected: boolean
  stand?: Packstand
  onSelect: (id: string) => void
}) {
  const t = useTranslations('packliste.profile')
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(person.id)}
      className={cn(
        'flex min-h-12 w-full items-center gap-3 rounded-lg border px-3 py-1.5 text-left text-sm transition-colors',
        selected
          ? 'border-primary bg-primary text-white dark:border-[hsl(var(--brand-green-heading))]'
          : 'border-transparent hover:bg-muted'
      )}
    >
      <span
        aria-hidden
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
          selected && 'ring-2 ring-white'
        )}
        style={getMitreisenderAvatarStyle(person, index)}
      >
        {getInitials(person.name, travelerNames)}
      </span>
      <span className={cn('min-w-0 flex-1 truncate', selected ? 'font-semibold' : 'font-medium')}>
        {person.name}
      </span>
      {stand && stand.gesamt > 0 && (
        <span
          className={cn('shrink-0 text-[13px] tabular-nums', selected ? 'text-white/85' : 'text-muted-foreground')}
        >
          {t('packstand', stand)}
        </span>
      )}
      {selected && <Check className="h-4 w-4 shrink-0" aria-hidden />}
    </button>
  )
}

interface PackProfilePersonGroupsProps {
  ownGroup: Mitreisender[]
  otherGroups: PackProfileGroup[]
  selectedProfile: string | null
  onProfileSelect: (profileId: string) => void
  packstaende?: Record<string, Packstand>
}

export function PackProfilePersonGroups({
  ownGroup,
  otherGroups,
  selectedProfile,
  onProfileSelect,
  packstaende,
}: PackProfilePersonGroupsProps) {
  const t = useTranslations('packliste.profile')
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({})
  const allNames = [...ownGroup, ...otherGroups.flatMap((g) => g.members)].map((m) => m.name)

  const zeilen = (members: Mitreisender[]) =>
    members.map((person, index) => (
      <ProfilZeile
        key={person.id}
        person={person}
        index={index}
        travelerNames={allNames}
        selected={selectedProfile === person.id}
        stand={packstaende?.[person.id]}
        onSelect={onProfileSelect}
      />
    ))

  return (
    <div className="space-y-3">
      {ownGroup.length > 0 && (
        <div className="space-y-0.5">
          <p className="pb-1 text-[13px] font-medium text-muted-foreground">{t('persons')}</p>
          {zeilen(ownGroup)}
        </div>
      )}

      {otherGroups.length > 0 && (
        <div className="space-y-0.5 border-t border-subtle pt-3">
          <p className="pb-1 text-[13px] font-medium text-muted-foreground">{t('otherGroups')}</p>
          {otherGroups.map((group) => {
            // Gewählte Person nie in einem zugeklappten Haushalt verstecken
            const open = expandedGroups[group.id] ?? group.members.some((m) => m.id === selectedProfile)
            return (
              <div key={group.id}>
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpandedGroups((prev) => ({ ...prev, [group.id]: !open }))}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-muted"
                >
                  <span className="min-w-0 truncate font-medium">
                    {group.name}
                    <span className="ml-1.5 font-normal text-muted-foreground">({group.members.length})</span>
                  </span>
                  <ChevronDown
                    className={cn('h-4 w-4 shrink-0 text-muted-foreground transition-transform', !open && '-rotate-90')}
                    aria-hidden
                  />
                </button>
                <Aufklappen offen={open}>
                  <div className="space-y-0.5">{zeilen(group.members)}</div>
                </Aufklappen>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

/** Kompakte Zeilenliste (Team-Übersicht) mit Gruppierung */
export function PackProfileGroupOverviewList({
  ownGroup,
  otherGroups,
  selectedProfile,
  renderRow,
}: {
  ownGroup: Mitreisender[]
  otherGroups: PackProfileGroup[]
  selectedProfile: string | null
  onProfileSelect?: (profileId: string) => void
  renderRow: (
    person: Mitreisender,
    index: number,
    opts: { isCurrent: boolean; subdued: boolean }
  ) => ReactNode
}) {
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({})

  return (
    <div className="space-y-3">
      {ownGroup.length > 0 && (
        <ul className="space-y-2">
          {ownGroup.map((person, index) =>
            renderRow(person, index, {
              isCurrent: selectedProfile === person.id,
              subdued: false,
            })
          )}
        </ul>
      )}
      {otherGroups.map((group) => {
        const open = expandedGroups[group.id] ?? false
        return (
          <div key={group.id} className="rounded-lg border border-border/50 bg-muted/15">
            <button
              type="button"
              onClick={() =>
                setExpandedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
              }
              className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-muted-foreground uppercase tracking-wide hover:bg-muted/30"
            >
              <span>
                {group.name} ({group.members.length})
              </span>
              {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            </button>
            <Aufklappen offen={open}>
              <ul className="space-y-2 px-2 pb-2 border-t border-border/40">
                {group.members.map((person, index) =>
                  renderRow(person, index, {
                    isCurrent: selectedProfile === person.id,
                    subdued: true,
                  })
                )}
              </ul>
            </Aufklappen>
          </div>
        )
      })}
    </div>
  )
}
