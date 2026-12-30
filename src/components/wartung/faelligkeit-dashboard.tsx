'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { Faelligkeit, FaelligkeitDashboard } from '@/lib/db/wartung'
import { FaelligkeitStatusIndicator } from '@/components/wartung/faelligkeit-ampel-badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { computeAlterJahre } from '@/lib/faelligkeit-status'
import { EinklappZeile } from '@/components/einklapp-zeile'
import { useEinklappListe } from '@/hooks/use-einklapp-liste'
import {
  BLOCK_ORDER,
  flattenFaelligkeitDashboard,
  groupFaelligkeitenByDuePeriod,
  type FaelligkeitTimeBlock,
} from '@/lib/faelligkeit-time-groups'
import { CheckCircle2, History, MoreVertical, Pencil, Trash2 } from 'lucide-react'
import { BrandEmptyState } from '@/components/brand-empty-state'
import { ListTile } from '@/components/list-tile'
import {
  EMPTY_ILLUSTRATION_CLASS,
  MaintenanceEmptyIllustration,
  SearchEmptyIllustration,
} from '@/components/brand-empty-illustrations'

type Zeile = { block: FaelligkeitTimeBlock; item: Faelligkeit }
const zeilenKey = (z: Zeile) => `${z.block}|${z.item.id}`

function TimeBlockHeading({ block, count }: { block: FaelligkeitTimeBlock; count: number }) {
  const t = useTranslations('wartung.timeBlock')
  return (
    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 px-1">
      {t(block)}
      <span className="font-normal normal-case tracking-normal text-muted-foreground/80">
        {' '}
        · {count}
      </span>
    </h3>
  )
}

function FaelligkeitCard({
  item,
  canAdmin,
  openMenuId,
  setOpenMenuId,
  onQuittieren,
  onHistorie,
  onEdit,
  onDelete,
}: {
  item: Faelligkeit
  canAdmin: boolean
  openMenuId: string | null
  setOpenMenuId: (id: string | null) => void
  onQuittieren: (item: Faelligkeit) => void
  onHistorie: (item: Faelligkeit) => void
  onEdit: (item: Faelligkeit) => void
  onDelete: (item: Faelligkeit) => void
}) {
  const t = useTranslations('wartung.card')
  const tCommon = useTranslations('common')
  const alter =
    item.typ === 'alter_anzeige' && item.bezug_datum && !item.gueltig_bis
      ? computeAlterJahre(item.bezug_datum)
      : null

  const showQuittieren = item.quittierung_erforderlich || item.sicherheitsrelevant

  return (
    <ListTile className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <FaelligkeitStatusIndicator status={item.ampel_status ?? 'ok'} />
        {/* Am PC steht die Fälligkeit in einer eigenen Spalte */}
        <div className="min-w-0 flex-1 lg:grid lg:grid-cols-[minmax(0,1fr)_14rem] lg:items-center lg:gap-x-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-brand-heading">{item.name}</span>
            </div>
            {(item.equipment_was || item.transport_name) && (
              <p className="mt-1 text-xs text-muted-foreground">
                {[item.equipment_was, item.transport_name].filter(Boolean).join(' · ')}
              </p>
            )}
          </div>
          <div className="mt-1.5 text-sm text-muted-foreground lg:mt-0">
            {item.naechste_faelligkeit && (
              <span>{t('faellig', { datum: item.naechste_faelligkeit.slice(0, 10) })}</span>
            )}
            {alter != null && (
              <span>
                {item.naechste_faelligkeit ? ' · ' : ''}
                {t('alter', { count: alter })}
              </span>
            )}
          </div>
        </div>
      </div>

      <div
        className="flex flex-col items-end gap-2 shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <DropdownMenu
          open={openMenuId === item.id}
          onOpenChange={(o) => setOpenMenuId(o ? item.id : null)}
        >
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0" aria-label={tCommon('actions')}>
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {showQuittieren && canAdmin && (
              <DropdownMenuItem
                onSelect={() => {
                  setOpenMenuId(null)
                  onQuittieren(item)
                }}
              >
                <CheckCircle2 className="h-4 w-4 mr-2" />
                {t('quittieren')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              onSelect={() => {
                setOpenMenuId(null)
                onHistorie(item)
              }}
            >
              <History className="h-4 w-4 mr-2" />
              {t('historie')}
            </DropdownMenuItem>
            {canAdmin && (
              <>
                <DropdownMenuItem
                  onSelect={() => {
                    setOpenMenuId(null)
                    onEdit(item)
                  }}
                >
                  <Pencil className="h-4 w-4 mr-2" />
                  {tCommon('edit')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className="text-destructive"
                  onSelect={() => {
                    setOpenMenuId(null)
                    onDelete(item)
                  }}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {tCommon('delete')}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </ListTile>
  )
}

export function FaelligkeitDashboardView({
  dashboard,
  filterTransportId,
  filterEquipmentId,
  canAdmin,
  onQuittieren,
  onHistorie,
  onEdit,
  onDelete,
}: {
  dashboard: FaelligkeitDashboard
  filterTransportId?: string | null
  filterEquipmentId?: string | null
  canAdmin: boolean
  onQuittieren: (item: Faelligkeit) => void
  onHistorie: (item: Faelligkeit) => void
  onEdit: (item: Faelligkeit) => void
  onDelete: (item: Faelligkeit) => void
}) {
  const t = useTranslations('wartung.empty')
  const tCommon = useTranslations('common')
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  const filteredDashboard = useMemo(() => {
    if (!filterTransportId && !filterEquipmentId) return dashboard
    const match = (item: Faelligkeit) =>
      (!filterTransportId || item.transport_id === filterTransportId) &&
      (!filterEquipmentId || item.equipment_id === filterEquipmentId)
    return {
      ueberfaellig: dashboard.ueberfaellig.filter(match),
      bald_faellig: dashboard.bald_faellig.filter(match),
      ok: dashboard.ok.filter(match),
      nur_info: dashboard.nur_info.filter(match),
    }
  }, [dashboard, filterTransportId, filterEquipmentId])

  const zeilen = useMemo<Zeile[]>(
    () =>
      groupFaelligkeitenByDuePeriod(flattenFaelligkeitDashboard(filteredDashboard)).flatMap(({ block, items }) =>
        items.map((item) => ({ block, item }))
      ),
    [filteredDashboard]
  )
  const eintraege = useEinklappListe(zeilen, zeilenKey, `${filterTransportId ?? ''}|${filterEquipmentId ?? ''}`)
  const groups = BLOCK_ORDER.map((block) => ({
    block,
    eintraege: eintraege.filter((e) => e.item.block === block),
  })).filter((g) => g.eintraege.length > 0)

  if (eintraege.length === 0) {
    const filtered = Boolean(filterTransportId || filterEquipmentId)
    return (
      <BrandEmptyState
        className="min-h-[40vh]"
        illustration={
          filtered ? (
            <SearchEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
          ) : (
            <MaintenanceEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
          )
        }
        title={filtered ? tCommon('noMatches') : t('title')}
        description={filtered ? t('filtered') : canAdmin ? t('admin') : t('reader')}
      />
    )
  }

  return (
    <div className="space-y-4">
      {groups.map(({ block, eintraege: gruppe }) => (
        <section key={block}>
          <TimeBlockHeading block={block} count={gruppe.filter((e) => e.bewegung !== 'zu').length} />
          <div>
            {gruppe.map(({ key, item: { item }, bewegung }) => (
              <EinklappZeile key={key} bewegung={bewegung}>
                <div className="pb-2">
                  <FaelligkeitCard
                    item={item}
                    canAdmin={canAdmin}
                    openMenuId={openMenuId}
                    setOpenMenuId={setOpenMenuId}
                    onQuittieren={onQuittieren}
                    onHistorie={onHistorie}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                </div>
              </EinklappZeile>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
