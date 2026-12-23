import { CardGridSkeleton, ListSkeleton } from '@/components/list-skeleton'

/** Übersicht als Karten-Raster, geöffnete Checkliste als Zeilen */
export function ChecklistenSkeleton({ label, liste = false }: { label: string; liste?: boolean }) {
  return (
    <div className="pt-4 md:pt-6">
      {liste ? <ListSkeleton rows={7} label={label} /> : <CardGridSkeleton label={label} className="gap-3" />}
    </div>
  )
}
