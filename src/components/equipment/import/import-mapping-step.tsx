'use client'

/** Schritt „Zuordnung“ des Ausrüstungsimports (#324): Spalten → Felder, eigene Werte → Stammdaten. */
import { useMemo } from 'react'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  EQUIPMENT_STATUS_VALUES,
  IMPORT_FIELDS,
  MITREISENDEN_TYPEN,
  MITREISENDEN_TYP_LABELS,
  distinctKategorien,
  distinctValues,
  encodeTarget,
  normalizeText,
  type ColumnTarget,
  type DraftRow,
  type EquipmentStatus,
  type KategorieChoice,
  type KategorieRef,
  type MitreisendenTyp,
  type ParsedTable,
  type StammRef,
  type TransportChoice,
  type TransportRef,
  type ValueMaps,
} from '@/lib/equipment-import'
import { compareText } from '@/lib/i18n/format'

type Props = {
  table: ParsedTable
  targets: ColumnTarget[]
  onTargetsChange: (t: ColumnTarget[]) => void
  rows: DraftRow[]
  maps: ValueMaps
  onMapsChange: (m: ValueMaps) => void
  kategorien: KategorieRef[]
  hauptkategorien: StammRef[]
  transports: TransportRef[]
  mitreisende: StammRef[]
}

const NEW = '__new__'
const NONE = '__none__'

function sampleValues(table: ParsedTable, col: number): string {
  const vals: string[] = []
  for (const r of table.rows) {
    const v = r[col]?.trim()
    if (v && !vals.includes(v)) vals.push(v)
    if (vals.length >= 3) break
  }
  return vals.join(' · ')
}

function MapRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] gap-1.5 sm:gap-3 items-center py-1.5 border-b border-subtle last:border-0">
      <span className="text-sm truncate" title={label}>
        {label}
      </span>
      {children}
    </div>
  )
}

export function ImportMappingStep({
  table,
  targets,
  onTargetsChange,
  rows,
  maps,
  onMapsChange,
  kategorien,
  hauptkategorien,
  transports,
  mitreisende,
}: Props) {
  const usedFields = new Set(targets.flatMap((t) => (t.kind === 'field' ? [t.field] : [])))
  const kategorieGroups = useMemo(() => {
    const groups = new Map<string, KategorieRef[]>()
    for (const k of kategorien) groups.set(k.hauptkategorie_titel, [...(groups.get(k.hauptkategorie_titel) ?? []), k])
    return [...groups.entries()].sort((a, b) => compareText(a[0], b[0]))
  }, [kategorien])

  const katValues = distinctKategorien(rows)
  const trValues = usedFields.has('transport') ? distinctValues(rows, 'transport') : []
  const statusValues = usedFields.has('status') ? distinctValues(rows, 'status') : []
  const typValues = usedFields.has('mitreisenden_typ') ? distinctValues(rows, 'mitreisenden_typ') : []

  const setTarget = (col: number, value: string) => {
    const next = [...targets]
    if (value.startsWith('field:')) {
      // Ein Feld nur einer Spalte zuordnen
      next.forEach((t, i) => {
        if (i !== col && t.kind === 'field' && `field:${t.field}` === value) next[i] = { kind: 'ignore' }
      })
      next[col] = { kind: 'field', field: value.slice(6) as (typeof IMPORT_FIELDS)[number]['key'] }
    } else if (value.startsWith('person:')) {
      next[col] = { kind: 'person', mitreisenderId: value.slice(7) }
    } else next[col] = { kind: 'ignore' }
    onTargetsChange(next)
  }

  const setKat = (key: string, c: KategorieChoice) =>
    onMapsChange({ ...maps, kategorien: { ...maps.kategorien, [key]: c } })
  const setTr = (key: string, c: TransportChoice) =>
    onMapsChange({ ...maps, transport: { ...maps.transport, [key]: c } })

  const hasWas = usedFields.has('was')
  const hasKat = usedFields.has('kategorie') || usedFields.has('hauptkategorie')

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-brand-heading">Spalten zuordnen</h3>
        <p className="text-xs text-muted-foreground">
          Vorbelegt anhand der Überschriften. Spalten mit Personennamen und „x“ lassen sich einem
          Mitreisenden zuordnen.
        </p>
        <div className="rounded-xl border border-subtle px-3">
          {table.headers.map((h, col) => (
            <MapRow key={`${h}-${col}`} label={h}>
              <div className="min-w-0 space-y-0.5">
                <Select value={encodeTarget(targets[col] ?? { kind: 'ignore' })} onValueChange={(v) => setTarget(col, v)}>
                  <SelectTrigger className="h-9" aria-label={`Ziel für Spalte „${h}“`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ignore">– nicht importieren –</SelectItem>
                    <SelectGroup>
                      <SelectLabel>Felder</SelectLabel>
                      {IMPORT_FIELDS.map((f) => (
                        <SelectItem key={f.key} value={`field:${f.key}`}>
                          {f.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                    {mitreisende.length > 0 && (
                      <SelectGroup>
                        <SelectLabel>Mitreisende (Spalte mit „x“)</SelectLabel>
                        {mitreisende.map((m) => (
                          <SelectItem key={m.id} value={`person:${m.id}`}>
                            {m.name}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    )}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground truncate">{sampleValues(table, col) || '(leer)'}</p>
              </div>
            </MapRow>
          ))}
        </div>
        {(!hasWas || !hasKat) && (
          <p className="text-xs text-destructive-text">
            {!hasWas ? 'Bitte eine Spalte als „Gegenstand“ zuordnen. ' : ''}
            {!hasKat ? 'Ohne Kategorie-Spalte landet alles in „Import › Sonstiges“.' : ''}
          </p>
        )}
      </section>

      {katValues.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-brand-heading">Kategorien</h3>
          <p className="text-xs text-muted-foreground">
            Eigene Begriffe einer vorhandenen Kategorie zuordnen oder neu anlegen lassen.
          </p>
          <div className="rounded-xl border border-subtle px-3">
            {katValues.map(({ key, hk, k }) => {
              const c = maps.kategorien[key]
              const value = c?.kind === 'existing' ? c.kategorieId : NEW
              return (
                <MapRow key={key} label={[hk, k].filter(Boolean).join(' › ')}>
                  <div className="min-w-0 space-y-1">
                    <Select
                      value={value}
                      onValueChange={(v) =>
                        setKat(
                          key,
                          v === NEW
                            ? { kind: 'new', titel: k || hk, hauptkategorie: c?.kind === 'new' ? c.hauptkategorie : hk || 'Import' }
                            : { kind: 'existing', kategorieId: v }
                        )
                      }
                    >
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NEW}>Neu anlegen: {k || hk}</SelectItem>
                        {kategorieGroups.map(([hkTitel, list]) => (
                          <SelectGroup key={hkTitel}>
                            <SelectLabel>{hkTitel}</SelectLabel>
                            {list.map((kat) => (
                              <SelectItem key={kat.id} value={kat.id}>
                                {kat.titel}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        ))}
                      </SelectContent>
                    </Select>
                    {c?.kind === 'new' && (
                      <div className="flex items-center gap-2">
                        <Label className="text-[11px] text-muted-foreground shrink-0">in</Label>
                        <Select
                          value={c.hauptkategorie}
                          onValueChange={(v) => setKat(key, { ...c, hauptkategorie: v })}
                        >
                          <SelectTrigger className="h-8 text-xs" aria-label="Hauptkategorie für neue Kategorie">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {[...new Set([c.hauptkategorie, ...hauptkategorien.map((h) => h.name)])].map((name) => (
                              <SelectItem key={name} value={name}>
                                {hauptkategorien.some((h) => normalizeText(h.name) === normalizeText(name))
                                  ? name
                                  : `${name} (neu)`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                </MapRow>
              )
            })}
          </div>
        </section>
      )}

      {trValues.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-brand-heading">Transportmittel</h3>
          <div className="rounded-xl border border-subtle px-3">
            {trValues.map((raw) => {
              const key = normalizeText(raw)
              const c = maps.transport[key]
              const value = c?.kind === 'existing' ? c.id : c?.kind === 'none' ? NONE : NEW
              return (
                <MapRow key={key} label={raw}>
                  <Select
                    value={value}
                    onValueChange={(v) =>
                      setTr(
                        key,
                        v === NEW ? { kind: 'new', name: raw } : v === NONE ? { kind: 'none' } : { kind: 'existing', id: v }
                      )
                    }
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {transports.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={NONE}>Kein Transportmittel</SelectItem>
                      <SelectItem value={NEW}>Neu anlegen: {raw}</SelectItem>
                    </SelectContent>
                  </Select>
                </MapRow>
              )
            })}
          </div>
        </section>
      )}

      {statusValues.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-brand-heading">Status</h3>
          <div className="rounded-xl border border-subtle px-3">
            {statusValues.map((raw) => {
              const key = normalizeText(raw)
              return (
                <MapRow key={key} label={raw}>
                  <Select
                    value={maps.status[key] ?? 'Normal'}
                    onValueChange={(v) =>
                      onMapsChange({ ...maps, status: { ...maps.status, [key]: v as EquipmentStatus } })
                    }
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {EQUIPMENT_STATUS_VALUES.map((s) => (
                        <SelectItem key={s} value={s}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </MapRow>
              )
            })}
          </div>
        </section>
      )}

      {typValues.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-brand-heading">Mitreisenden-Typ</h3>
          <div className="rounded-xl border border-subtle px-3">
            {typValues.map((raw) => {
              const key = normalizeText(raw)
              return (
                <MapRow key={key} label={raw}>
                  <Select
                    value={maps.mitreisendenTyp[key] ?? 'pauschal'}
                    onValueChange={(v) =>
                      onMapsChange({
                        ...maps,
                        mitreisendenTyp: { ...maps.mitreisendenTyp, [key]: v as MitreisendenTyp },
                      })
                    }
                  >
                    <SelectTrigger className="h-9">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MITREISENDEN_TYPEN.map((t) => (
                        <SelectItem key={t} value={t}>
                          {MITREISENDEN_TYP_LABELS[t]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </MapRow>
              )
            })}
          </div>
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        „Immer dabei“, „Erst am Abreisetag“ und Personen-Spalten gelten als gesetzt bei „x“, „ja“,
        „1“ oder „✓“.
      </p>
    </div>
  )
}
