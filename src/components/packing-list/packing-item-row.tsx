'use client'

/**
 * Eine Zeile der Packliste (#245) – Abhaken je Person/Gruppe, Menü, Vormerken, Gewichte.
 * Aus `packing-list-enhanced.tsx` ausgelagert; Verhalten unverändert.
 */
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { MoreVertical, Edit2, Trash2, RotateCcw, Check, Clock, AlertTriangle, ArrowRightLeft } from "lucide-react";
import { useMemo, useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import {
  PackingItem as DBPackingItem,
  type Mitreisender,
  type TransportVehicle,
} from '@/lib/db/types';
import { MarkAllConfirmationDialog, type TravelerForMarkAll } from "@/components/mark-all-confirmation-dialog";
import { cn, getInitials } from "@/lib/utils";
import { TransportIcon } from "@/lib/transport-icons";
import { sortMitreisendenZeilenNachStammdaten } from "@/lib/mitreisenden-sort";
import { buildPackProfileGroups } from '@/lib/pack-profile-groups';
import { PauschalGruppeBadge } from '@/components/pauschal-gruppe-badge';
import {
  canTogglePauschalForOwnGruppe,
  canToggleGruppeCheckbox,
  resolveActiveGruppeIdForPacking,
  isGruppeFullyPacked,
  areAllGruppenFullyPacked,
  getOwnGruppePackingState,
  resolvePauschalHidePacked,
  resolveGruppeName,
  getSelectedGruppeIdsFromAssignment,
  type PauschalGruppenFilter,
} from '@/lib/pauschal-gruppen';

import {
  isAusgemustertStatus,
  ausgemustertHint as getAusgemustertHint,
} from '@/lib/packlist-visibility';
import { useTranslations } from 'next-intl';

export interface PackingItemProps {
  id: string;
  was: string;
  anzahl: number;
  gepackt: boolean;
  gepackt_vorgemerkt?: boolean;
  mitreisende?: Array<{ mitreisender_id: string; mitreisender_name: string; gepackt: boolean; gepackt_vorgemerkt?: boolean; anzahl?: number }>;
  bemerkung?: string | null;
  transport_name?: string | null;
  mitreisenden_typ: 'pauschal' | 'alle' | 'ausgewaehlte';
  onToggle: (id: string) => void;
  /** Explizites Setzen des Gepackt-Status (für Undo bei Pauschal – vermeidet Stale-Closure) */
  onSetPacked?: (id: string, gepackt: boolean) => void;
  /** Explizites Setzen des Gepackt-Status pro Mitreisender (für Undo) */
  onSetMitreisenderPacked?: (packingItemId: string, mitreisenderId: string, gepackt: boolean) => void;
  onToggleMitreisender: (packingItemId: string, mitreisenderId: string, currentStatus: boolean) => void;
  onEdit: (item: DBPackingItem) => void;
  /** id + optional forMitreisenderId (nur diesen Mitreisenden entfernen) */
  onDelete: (id: string, forMitreisenderId?: string | null) => void;
  /** Ausgemusterten Eintrag durch Nachfolger aus der Ausrüstung ersetzen */
  onReplaceWithSuccessor?: (item: DBPackingItem) => void;
  successorAlreadyOnList?: boolean;
  /** Admin: vorgemerkte Einträge bestätigen (Checkbox-Klick) */
  onConfirmVorgemerkt?: (packingItemId: string, mitreisenderId?: string) => void;
  /** Admin: Vormerkung entfernen (Drei-Punkte-Menü) */
  onRemoveVorgemerkt?: (packingItemId: string, mitreisenderId?: string) => void;
  canConfirmVorgemerkt?: boolean;
  canEditPauschalEntries?: boolean;
  details?: string;
  fullItem: DBPackingItem;
  selectedProfile: string | null;
  hidePackedItems: boolean;
  vacationMitreisende?: Mitreisender[];
  /** Eigene Reisegruppe – im Modus „Alle“ nur deren Haken an Einträgen anzeigen */
  ownGroupMitreisende?: Mitreisender[];
  transportVehicles?: TransportVehicle[];
  onMarkAllConfirm?: (selectedTravelerIds: string[]) => void;
  onShowToast?: (itemName: string, travelerName: string | undefined, undoAction: () => void) => void;
  isTemporaer?: boolean;
  /** true: „x/y Personen“-Button mit Popup; false: Personen inline mit Kürzel + Checkbox */
  showPersonStatusAsPopover?: boolean;
  multiGroupActive?: boolean;
  ownGruppeId?: string | null;
  isAdmin?: boolean;
  gruppenMap?: Map<string, string>;
  vacationGroups?: ReturnType<typeof buildPackProfileGroups>;
  onOpenAssignment?: (item: DBPackingItem) => void;
  onToggleGruppe?: (packingItemId: string, gruppeId: string, currentStatus: boolean) => void;
  /** Explizites Setzen des Gepackt-Status pro Haushalt/Gruppe (für Undo) */
  onSetGruppePacked?: (packingItemId: string, gruppeId: string, gepackt: boolean) => void;
  pauschalGruppenFilter?: PauschalGruppenFilter;
  bulkSelectionMode?: boolean;
  bulkSelected?: boolean;
  bulkSelectable?: boolean;
  onBulkSelectionToggle?: () => void;
  onBulkSelectionStart?: () => void;
  /** Wechsel der Hauptkategorie – kein Ausblend-Animationseffekt */
  packListTabKey?: string;
  /** Kurz hervorheben nach Sidebar-Suchtreffer */
  searchFocusHighlight?: boolean;
  /** Ausgemusterte Einträge hervorheben (Standard: ja, sobald Status gesetzt ist) */
  highlightAusgemustert?: boolean;
}

export const PackingItem: React.FC<PackingItemProps> = ({
  id,
  was,
  anzahl,
  gepackt,
  gepackt_vorgemerkt,
  bemerkung,
  transport_name: _transport_name,
  mitreisenden_typ,
  mitreisende,
  onToggle,
  onSetPacked,
  onSetMitreisenderPacked,
  onToggleMitreisender,
  onEdit,
  onDelete,
  onReplaceWithSuccessor,
  successorAlreadyOnList = false,
  onConfirmVorgemerkt,
  onRemoveVorgemerkt,
  canConfirmVorgemerkt,
  canEditPauschalEntries = false,
  details,
  fullItem,
  selectedProfile,
  hidePackedItems,
  vacationMitreisende = [],
  ownGroupMitreisende = [],
  transportVehicles = [],
  onMarkAllConfirm,
  onShowToast,
  isTemporaer = false,
  showPersonStatusAsPopover = true,
  multiGroupActive = false,
  ownGruppeId = null,
  isAdmin = false,
  gruppenMap = new Map(),
  vacationGroups,
  onOpenAssignment,
  onToggleGruppe,
  onSetGruppePacked,
  pauschalGruppenFilter = 'alle',
  bulkSelectionMode = false,
  bulkSelected = false,
  bulkSelectable = false,
  onBulkSelectionToggle,
  onBulkSelectionStart,
  packListTabKey,
  searchFocusHighlight = false,
  highlightAusgemustert = true,
}) => {
  const t = useTranslations('packliste.item');
  const tc = useTranslations('common');
  const tp = useTranslations('packliste.profile');
  const [showMarkAllDialog, setShowMarkAllDialog] = useState(false);
  const [personListPopoverOpen, setPersonListPopoverOpen] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [hasExited, setHasExited] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const previousShouldHideRef = useRef<boolean | 'init'>('init');
  const allowHideAnimationRef = useRef(false);
  const lastPackListTabKeyRef = useRef(packListTabKey);
  const lastPauschalFilterRef = useRef(pauschalGruppenFilter);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTriggeredRef = useRef(false);
  /** Nach Long-Press den folgenden Klick ignorieren (sonst sofort wieder abgewählt). */
  const suppressBulkToggleRef = useRef(false);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const moveLongPress = useCallback(
    (clientX: number, clientY: number) => {
      const start = longPressStartRef.current;
      if (!start) return;
      const dx = clientX - start.x;
      const dy = clientY - start.y;
      if (Math.hypot(dx, dy) > 12) clearLongPressTimer();
    },
    [clearLongPressTimer]
  );

  const endLongPress = useCallback(() => {
    clearLongPressTimer();
    longPressStartRef.current = null;
  }, [clearLongPressTimer]);

  const startLongPress = useCallback(
    (clientX: number, clientY: number) => {
      if (!bulkSelectable || bulkSelectionMode || !onBulkSelectionStart) return;
      longPressTriggeredRef.current = false;
      longPressStartRef.current = { x: clientX, y: clientY };
      clearLongPressTimer();
      longPressTimerRef.current = setTimeout(() => {
        longPressTriggeredRef.current = true;
        suppressBulkToggleRef.current = true;
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(30);
        }
        onBulkSelectionStart();
      }, 450);
    },
    [bulkSelectable, bulkSelectionMode, onBulkSelectionStart, clearLongPressTimer]
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!bulkSelectable || bulkSelectionMode || !onBulkSelectionStart) return;
      if (event.button !== 0) return;
      const target = event.target as HTMLElement;
      if (target.closest('[data-no-bulk-long-press]')) return;
      startLongPress(event.clientX, event.clientY);
    },
    [bulkSelectable, bulkSelectionMode, onBulkSelectionStart, startLongPress]
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      moveLongPress(event.clientX, event.clientY);
    },
    [moveLongPress]
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const wasLongPress = longPressTriggeredRef.current;
      if (wasLongPress) {
        event.preventDefault();
        event.stopPropagation();
      }
      endLongPress();
      if (wasLongPress) {
        window.setTimeout(() => {
          suppressBulkToggleRef.current = false;
          longPressTriggeredRef.current = false;
        }, 0);
      }
    },
    [endLongPress]
  );

  const handlePointerCancel = useCallback(() => {
    if (longPressTriggeredRef.current) {
      window.setTimeout(() => {
        suppressBulkToggleRef.current = false;
        longPressTriggeredRef.current = false;
      }, 0);
    }
    endLongPress();
  }, [endLongPress]);

  const handleContextMenu = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (bulkSelectable && !bulkSelectionMode) {
        event.preventDefault();
      }
    },
    [bulkSelectable, bulkSelectionMode]
  );

  const handleBulkRowClick = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      if (suppressBulkToggleRef.current || longPressTriggeredRef.current) {
        suppressBulkToggleRef.current = false;
        longPressTriggeredRef.current = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!bulkSelectionMode || !bulkSelectable || !onBulkSelectionToggle) return;
      const target = event.target as HTMLElement;
      if (
        target.closest(
          'button, a, input, label, [role="checkbox"], [role="menuitem"], [data-no-bulk-select]'
        )
      ) {
        return;
      }
      onBulkSelectionToggle();
    },
    [bulkSelectionMode, bulkSelectable, onBulkSelectionToggle]
  );

  useEffect(() => () => clearLongPressTimer(), [clearLongPressTimer]);

  const showBulkSelectCheckbox = bulkSelectionMode && bulkSelectable;

  // Sanftes Hervorheben, wenn sich der Status dieser Zeile ändert (eigene Aktion oder Remote-Sync).
  const statusSignature = useMemo(() => {
    const mit = (mitreisende ?? [])
      .map((m) => `${m.mitreisender_id}:${m.gepackt ? 1 : 0}:${m.gepackt_vorgemerkt ? 1 : 0}:${m.anzahl ?? ''}`)
      .sort()
      .join('|');
    const grup = (fullItem.gruppen ?? [])
      .map((g) => `${g.gruppe_id}:${g.gepackt ? 1 : 0}:${g.gepackt_vorgemerkt ? 1 : 0}`)
      .sort()
      .join('|');
    return `${gepackt ? 1 : 0}:${gepackt_vorgemerkt ? 1 : 0}:${anzahl}:${mit}:${grup}`;
  }, [gepackt, gepackt_vorgemerkt, anzahl, mitreisende, fullItem.gruppen]);
  const prevStatusSignatureRef = useRef<string | null>(null);
  const [justUpdated, setJustUpdated] = useState(false);
  useEffect(() => {
    if (prevStatusSignatureRef.current === null) {
      prevStatusSignatureRef.current = statusSignature;
      return;
    }
    if (prevStatusSignatureRef.current === statusSignature) return;
    prevStatusSignatureRef.current = statusSignature;
    setJustUpdated(true);
    const t = setTimeout(() => setJustUpdated(false), 1100);
    return () => clearTimeout(t);
  }, [statusSignature]);

  const effectivePacked = (g: boolean, v?: boolean) => g || !!v;

  const pauschalModus = fullItem.pauschal_gruppen_modus ?? 'einmal';
  const usesGruppenCheckboxes =
    multiGroupActive &&
    mitreisenden_typ === 'pauschal' &&
    (pauschalModus === 'pro_gruppe' ||
      pauschalModus === 'ausgewaehlte_gruppen' ||
      (fullItem.gruppen ?? []).length > 0);
  const ownGruppeEntry = useMemo(
    () => getOwnGruppePackingState(fullItem, ownGruppeId ?? null),
    [fullItem, ownGruppeId]
  );
  const activeGruppeId = useMemo(
    () => resolveActiveGruppeIdForPacking(selectedProfile, vacationMitreisende, ownGruppeId ?? null),
    [selectedProfile, vacationMitreisende, ownGruppeId]
  );
  const activeGruppeEntry = useMemo(
    () => getOwnGruppePackingState(fullItem, activeGruppeId),
    [fullItem, activeGruppeId]
  );
  const toggleGruppeId = selectedProfile ? activeGruppeId : ownGruppeId;
  const toggleGruppeEntry = selectedProfile ? activeGruppeEntry : ownGruppeEntry;
  const allGruppenFullyPacked = useMemo(
    () => areAllGruppenFullyPacked(fullItem, !!canConfirmVorgemerkt),
    [fullItem, canConfirmVorgemerkt]
  );
  const ownGruppeFullyPacked = useMemo(() => {
    return ownGruppeEntry ? isGruppeFullyPacked(ownGruppeEntry, !!canConfirmVorgemerkt) : false
  }, [ownGruppeEntry, canConfirmVorgemerkt]);
  const activeGruppeFullyPacked = useMemo(() => {
    return activeGruppeEntry ? isGruppeFullyPacked(activeGruppeEntry, !!canConfirmVorgemerkt) : false
  }, [activeGruppeEntry, canConfirmVorgemerkt]);
  const showGruppenChipsRow =
    multiGroupActive && mitreisenden_typ === 'pauschal' && pauschalGruppenFilter === 'alle';
  const allVacationGruppeIds = useMemo(() => {
    if (vacationGroups) {
      const ids: string[] = [];
      if (vacationGroups.ownGroup.length > 0 && ownGruppeId) {
        ids.push(ownGruppeId);
      }
      for (const g of vacationGroups.otherGroups) {
        if (g.members.length > 0) {
          ids.push(g.id);
        }
      }
      return ids;
    }
    return (fullItem.gruppen ?? []).map((g) => g.gruppe_id);
  }, [vacationGroups, ownGruppeId, fullItem.gruppen]);
  const assignedGruppeIds = useMemo(
    () =>
      getSelectedGruppeIdsFromAssignment(
        pauschalModus,
        fullItem.verantwortliche_gruppe_id,
        (fullItem.gruppen ?? []).map((g) => g.gruppe_id),
        allVacationGruppeIds
      ),
    [
      pauschalModus,
      fullItem.verantwortliche_gruppe_id,
      fullItem.gruppen,
      allVacationGruppeIds,
    ]
  );
  const assignedGroupsForChipsRow = useMemo(() => {
    const nameById = new Map<string, string>();
    if (vacationGroups) {
      if (ownGruppeId) {
        nameById.set(ownGruppeId, gruppenMap.get(ownGruppeId) ?? tp('ownGroup'));
      }
      for (const g of vacationGroups.otherGroups) {
        if (g.members.length > 0) {
          nameById.set(g.id, g.name);
        }
      }
    }
    for (const g of fullItem.gruppen ?? []) {
      nameById.set(
        g.gruppe_id,
        resolveGruppeName(g.gruppe_id, gruppenMap, g.gruppe_name)
      );
    }
    if (fullItem.verantwortliche_gruppe_id) {
      nameById.set(
        fullItem.verantwortliche_gruppe_id,
        resolveGruppeName(
          fullItem.verantwortliche_gruppe_id,
          gruppenMap,
          fullItem.verantwortliche_gruppe_name
        )
      );
    }
    return assignedGruppeIds.map((id) => ({
      id,
      name: nameById.get(id) ?? id,
    }));
  }, [
    assignedGruppeIds,
    vacationGroups,
    ownGruppeId,
    gruppenMap,
    fullItem.gruppen,
    fullItem.verantwortliche_gruppe_id,
    fullItem.verantwortliche_gruppe_name,
    tp,
  ]);
  const mainGruppenCheckboxChecked = selectedProfile
    ? activeGruppeFullyPacked
    : pauschalGruppenFilter === 'eigene'
      ? ownGruppeFullyPacked
      : allGruppenFullyPacked;
  const ownGruppeVorgemerkt = !!toggleGruppeEntry?.gepackt_vorgemerkt && !toggleGruppeEntry?.gepackt;
  const canToggleOwnGruppeMain =
    !!toggleGruppeId &&
    !!toggleGruppeEntry &&
    canEditPauschalEntries &&
    canToggleGruppeCheckbox(toggleGruppeId, ownGruppeId, isAdmin);

  type MitreisendeRow = NonNullable<typeof mitreisende>[number];

  /** Im Modus „Alle“: nur Personen der eigenen Gruppe in der Zeilen-UI */
  const mitreisendeRowsForUi = useMemo((): MitreisendeRow[] => {
    if (selectedProfile !== null) return mitreisende ?? [];
    const ownIds = new Set(ownGroupMitreisende.map((m) => m.id));
    const base = mitreisende ?? [];
    if (base.length === 0 && mitreisenden_typ === 'alle' && ownGroupMitreisende.length > 0) {
      return ownGroupMitreisende.map((m) => ({
        mitreisender_id: m.id,
        mitreisender_name: m.name,
        gepackt: false,
      }));
    }
    return base.filter((m) => ownIds.has(m.mitreisender_id));
  }, [selectedProfile, mitreisende, mitreisenden_typ, ownGroupMitreisende]);

  /** Scope-Zeilen für „Alles abhaken“-Dialog (voller Packprofil-Scope) */
  const mitreisendeRowsForScope = useMemo((): MitreisendeRow[] => {
    const base = mitreisende ?? [];
    if (base.length === 0 && mitreisenden_typ === 'alle' && vacationMitreisende.length > 0) {
      return vacationMitreisende.map((m) => ({
        mitreisender_id: m.id,
        mitreisender_name: m.name,
        gepackt: false,
      }));
    }
    const scopeIds = new Set(vacationMitreisende.map((m) => m.id));
    return base.filter((m) => scopeIds.has(m.mitreisender_id));
  }, [mitreisende, mitreisenden_typ, vacationMitreisende]);

  const isFullyPacked = useMemo(() => {
    if (mitreisenden_typ === 'pauschal') {
      const effectiveFilterGruppeId = selectedProfile
        ? activeGruppeId ?? null
        : ownGruppeId ?? null
      const packed = resolvePauschalHidePacked(fullItem, {
        multiGroupActive,
        pauschalGruppenFilter,
        filterGruppeId: effectiveFilterGruppeId,
        canConfirmVorgemerkt: !!canConfirmVorgemerkt,
        finalOnly: false,
        allVacationGruppeIds,
      })
      if (packed !== null) return packed
      return effectivePacked(gepackt, gepackt_vorgemerkt)
    }
    const rows = selectedProfile === null ? mitreisendeRowsForUi : (mitreisende ?? []);
    return rows.length > 0 && rows.every((m) => effectivePacked(m.gepackt, m.gepackt_vorgemerkt));
  }, [
    mitreisenden_typ,
    gepackt,
    gepackt_vorgemerkt,
    mitreisende,
    selectedProfile,
    mitreisendeRowsForUi,
    multiGroupActive,
    pauschalGruppenFilter,
    ownGruppeId,
    activeGruppeId,
    fullItem,
    allVacationGruppeIds,
    canConfirmVorgemerkt,
  ]);

  const pauschalHidePacked = useMemo(() => {
    if (mitreisenden_typ !== 'pauschal') return null
    const effectiveFilterGruppeId = selectedProfile
      ? activeGruppeId ?? null
      : ownGruppeId ?? null
    return resolvePauschalHidePacked(fullItem, {
      multiGroupActive,
      pauschalGruppenFilter,
      filterGruppeId: effectiveFilterGruppeId,
      canConfirmVorgemerkt: !!canConfirmVorgemerkt,
      finalOnly: !!canConfirmVorgemerkt,
      allVacationGruppeIds,
    })
  }, [
    mitreisenden_typ,
    multiGroupActive,
    pauschalGruppenFilter,
    selectedProfile,
    activeGruppeId,
    fullItem,
    ownGruppeId,
    canConfirmVorgemerkt,
    allVacationGruppeIds,
  ])

  /** Nur final gepackt (gepackt=true), nicht vorgemerkt – für Eltern bei „Gepacktes ausblenden“ */
  const isFullyPackedFinal = useMemo(() => {
    if (mitreisenden_typ === 'pauschal') {
      const effectiveFilterGruppeId = selectedProfile
        ? activeGruppeId ?? null
        : ownGruppeId ?? null
      const packed = resolvePauschalHidePacked(fullItem, {
        multiGroupActive,
        pauschalGruppenFilter,
        filterGruppeId: effectiveFilterGruppeId,
        canConfirmVorgemerkt: !!canConfirmVorgemerkt,
        finalOnly: true,
        allVacationGruppeIds,
      })
      if (packed !== null) return packed
      return gepackt
    }
    const rows = selectedProfile === null ? mitreisendeRowsForUi : (mitreisende ?? []);
    return rows.length > 0 && rows.every((m) => m.gepackt);
  }, [
    mitreisenden_typ,
    gepackt,
    mitreisende,
    selectedProfile,
    mitreisendeRowsForUi,
    multiGroupActive,
    pauschalGruppenFilter,
    ownGruppeId,
    activeGruppeId,
    fullItem,
    canConfirmVorgemerkt,
    allVacationGruppeIds,
  ]);

  const isScopeFullyPackedFinal = useMemo(() => {
    if (mitreisenden_typ === 'pauschal') {
      if (usesGruppenCheckboxes) return (fullItem.gruppen ?? []).every((g) => g.gepackt);
      return gepackt;
    }
    return mitreisendeRowsForScope.length > 0 && mitreisendeRowsForScope.every((m) => m.gepackt);
  }, [mitreisenden_typ, gepackt, mitreisendeRowsForScope, usesGruppenCheckboxes, fullItem.gruppen]);

  // Calculate packed count for individual items (gepackt OR vorgemerkt zählt als gepackt für Anzeige)
  const packedCount = useMemo(() => {
    if (mitreisenden_typ === 'pauschal') return effectivePacked(gepackt, gepackt_vorgemerkt) ? 1 : 0;
    const rows = selectedProfile === null ? mitreisendeRowsForUi : (mitreisende ?? []);
    return rows.filter((m) => effectivePacked(m.gepackt, m.gepackt_vorgemerkt)).length;
  }, [mitreisenden_typ, gepackt, gepackt_vorgemerkt, mitreisende, selectedProfile, mitreisendeRowsForUi]);

  /** Nur final gepackt – für Admin-Anzeige x/4 Personen */
  const packedCountFinal = useMemo(() => {
    if (mitreisenden_typ === 'pauschal') return gepackt ? 1 : 0;
    const rows = selectedProfile === null ? mitreisendeRowsForUi : (mitreisende ?? []);
    return rows.filter((m) => m.gepackt).length;
  }, [mitreisenden_typ, gepackt, mitreisende, selectedProfile, mitreisendeRowsForUi]);

  /** Namen der Mitreisenden mit Vormerkung – für Admin-Anzeige "(Prüfen: …)" */
  const vorgemerktNames = useMemo(() => {
    if (mitreisenden_typ === 'pauschal') return [];
    const rows = selectedProfile === null ? mitreisendeRowsForUi : (mitreisende ?? []);
    return rows
      .filter((m) => !!m.gepackt_vorgemerkt && !m.gepackt)
      .map((m) => m.mitreisender_name);
  }, [mitreisenden_typ, mitreisende, selectedProfile, mitreisendeRowsForUi]);

  const totalCount = useMemo(() => {
    if (mitreisenden_typ === 'pauschal') return 1;
    const rows = selectedProfile === null ? mitreisendeRowsForUi : (mitreisende ?? []);
    return rows.length;
  }, [mitreisenden_typ, mitreisende, selectedProfile, mitreisendeRowsForUi]);

  /** Reihenfolge „Admin → Kind → …“ wie in Packprofil-Sidebar (Stammdaten aus Urlaub) */
  const mitreisendeFuerPopover = useMemo(() => {
    const list = selectedProfile === null ? mitreisendeRowsForUi : (mitreisende ?? []);
    if (!list.length) return list;
    const order = sortMitreisendenZeilenNachStammdaten(
      list.map((m) => ({ id: m.mitreisender_id, name: m.mitreisender_name })),
      ownGroupMitreisende.length > 0 ? ownGroupMitreisende : vacationMitreisende
    ).map((r) => r.id);
    const byId = new Map(list.map((m) => [m.mitreisender_id, m]));
    const ordered = order.map((tid) => byId.get(tid)).filter(Boolean) as typeof list;
    return ordered.length > 0 ? ordered : list;
  }, [mitreisende, selectedProfile, mitreisendeRowsForUi, ownGroupMitreisende, vacationMitreisende]);

  // Determine if checkbox should be enabled
  const canTogglePauschal =
    mitreisenden_typ === 'pauschal' &&
    !usesGruppenCheckboxes &&
    canEditPauschalEntries &&
    canTogglePauschalForOwnGruppe(fullItem, ownGruppeId, isAdmin);

  // Get selected traveler's item
  const selectedTravelerItem = useMemo(() => {
    if (!selectedProfile || !mitreisende) return null;
    return mitreisende.find(m => m.mitreisender_id === selectedProfile);
  }, [selectedProfile, mitreisende]);

  /** Transport-Icons: im Personen-Profil ein Icon, im Alle-Profil ggf. mehrere unterschiedliche */
  const displayTransports = useMemo((): TransportVehicle[] => {
    const byId = (transportId: string | null | undefined): TransportVehicle | null => {
      if (!transportId) return null
      return transportVehicles.find((tv) => tv.id === transportId) ?? null
    }

    if (selectedProfile !== null) {
      const person = fullItem.mitreisende?.find((m) => m.mitreisender_id === selectedProfile)
      const tv = byId(person?.transport_id ?? fullItem.transport_id)
      return tv ? [tv] : []
    }

    const mainId = fullItem.transport_id ?? null
    const personTransportIds = (fullItem.mitreisende ?? [])
      .map((m) => m.transport_id ?? mainId)
      .filter((id): id is string => !!id)
    const others = [...new Set(personTransportIds.filter((id) => id !== mainId))]
    const icons: TransportVehicle[] = []
    const mainTv = byId(mainId)
    if (mainTv) icons.push(mainTv)
    for (const id of others) {
      const tv = byId(id)
      if (tv) icons.push(tv)
    }
    if (icons.length === 0 && personTransportIds.length > 0) {
      return [...new Set(personTransportIds)]
        .map((id) => byId(id))
        .filter((tv): tv is TransportVehicle => tv != null)
    }
    return icons
  }, [fullItem, selectedProfile, transportVehicles]);

  /** Gepackt für Transparenz-Anzeige (opacity-60): Admin nur bei final gepackt, sonst auch vorgemerkt */
  const isPackedForOpacity = useMemo(() => {
    if (canConfirmVorgemerkt) {
      if (mitreisenden_typ === 'pauschal') {
        if (usesGruppenCheckboxes) {
          if (selectedProfile) return !!activeGruppeEntry?.gepackt;
          return pauschalGruppenFilter === 'eigene' ? !!ownGruppeEntry?.gepackt : (fullItem.gruppen ?? []).every((g) => g.gepackt);
        }
        return gepackt;
      }
      if (selectedProfile) return selectedTravelerItem ? !!selectedTravelerItem.gepackt : false;
      return isFullyPackedFinal;
    }
    if (mitreisenden_typ === 'pauschal') {
      if (usesGruppenCheckboxes) {
        if (selectedProfile) return activeGruppeFullyPacked;
        return pauschalGruppenFilter === 'eigene' ? ownGruppeFullyPacked : allGruppenFullyPacked;
      }
      return effectivePacked(gepackt, gepackt_vorgemerkt);
    }
    if (selectedProfile) return selectedTravelerItem ? effectivePacked(selectedTravelerItem.gepackt, selectedTravelerItem.gepackt_vorgemerkt) : false;
    return isFullyPacked;
  }, [
    canConfirmVorgemerkt,
    mitreisenden_typ,
    gepackt,
    gepackt_vorgemerkt,
    selectedProfile,
    selectedTravelerItem,
    isFullyPacked,
    isFullyPackedFinal,
    usesGruppenCheckboxes,
    pauschalGruppenFilter,
    ownGruppeEntry,
    activeGruppeEntry,
    ownGruppeFullyPacked,
    activeGruppeFullyPacked,
    allGruppenFullyPacked,
    fullItem.gruppen,
  ]);

  // Check if item should be hidden in individual profile view
  const shouldHideInProfileView = useMemo(() => {
    if (!hidePackedItems) return false;
    // Aktuell/zukünftig: Ausgemustert sichtbar lassen (Aufräumen), auch wenn gepackt
    if (highlightAusgemustert && isAusgemustertStatus(fullItem)) return false;
    if (mitreisenden_typ === 'pauschal') {
      if (pauschalHidePacked !== null) return pauschalHidePacked
      return canConfirmVorgemerkt ? isFullyPackedFinal : isFullyPacked
    }
    if (pauschalHidePacked !== null) {
      return pauschalHidePacked
    }
    if (selectedProfile) {
      // Mitreisender-Einträge: Eltern nur final gepackt ausblenden
      const packed = selectedTravelerItem
        ? (canConfirmVorgemerkt ? selectedTravelerItem.gepackt : effectivePacked(selectedTravelerItem.gepackt, selectedTravelerItem.gepackt_vorgemerkt))
        : false;
      return packed;
    }
    return canConfirmVorgemerkt ? isFullyPackedFinal : isFullyPacked;
  }, [
    hidePackedItems,
    highlightAusgemustert,
    fullItem,
    mitreisenden_typ,
    pauschalHidePacked,
    selectedProfile,
    selectedTravelerItem,
    canConfirmVorgemerkt,
    isFullyPacked,
    isFullyPackedFinal,
  ]);

  const hidePackedActive = hidePackedItems && shouldHideInProfileView;

  const requestHideAnimation = () => {
    allowHideAnimationRef.current = true;
  };

  // Tab- / Filterwechsel: sofort ausblenden, keine Animation (nicht bei hidePackedActive-Wechsel!)
  useLayoutEffect(() => {
    const tabChanged = lastPackListTabKeyRef.current !== packListTabKey;
    const filterChanged = lastPauschalFilterRef.current !== pauschalGruppenFilter;
    if (!tabChanged && !filterChanged) return;

    lastPackListTabKeyRef.current = packListTabKey;
    lastPauschalFilterRef.current = pauschalGruppenFilter;
    previousShouldHideRef.current = 'init';
    allowHideAnimationRef.current = false;
    setIsExiting(false);
  }, [packListTabKey, pauschalGruppenFilter]);

  // Micro-Animation nur beim Abhaken (Übergang sichtbar → ausblenden)
  useLayoutEffect(() => {
    if (!hidePackedActive) {
      previousShouldHideRef.current = false;
      allowHideAnimationRef.current = false;
      setIsExiting(false);
      setHasExited(false);
      return;
    }

    const shouldAnimate =
      allowHideAnimationRef.current &&
      previousShouldHideRef.current !== 'init' &&
      previousShouldHideRef.current === false;

    previousShouldHideRef.current = true;
    allowHideAnimationRef.current = false;

    if (shouldAnimate) {
      setIsExiting(true);
      setHasExited(false);
      const t = setTimeout(() => {
        setHasExited(true);
        setIsExiting(false);
      }, 280);
      return () => clearTimeout(t);
    }

    setIsExiting(false);
    setHasExited(true);
    return undefined;
  }, [hidePackedActive]);

  const handleGruppenMainToggle = () => {
    if (!onToggleGruppe || !toggleGruppeId || !toggleGruppeEntry || !canToggleOwnGruppeMain) return;
    const currentEffective = canConfirmVorgemerkt
      ? toggleGruppeEntry.gepackt
      : toggleGruppeEntry.gepackt || !!toggleGruppeEntry.gepackt_vorgemerkt;
    const wasUnpacked = !currentEffective;
    const itemId = id;
    const gruppeId = toggleGruppeId;
    if (hidePackedItems && wasUnpacked) requestHideAnimation();
    onToggleGruppe(id, toggleGruppeId, currentEffective);
    if (hidePackedItems && wasUnpacked && onShowToast) {
      const nextGruppen = (fullItem.gruppen ?? []).map((g) => {
        if (g.gruppe_id !== toggleGruppeId) return g;
        if (canConfirmVorgemerkt) {
          return { ...g, gepackt: true, gepackt_vorgemerkt: false };
        }
        return { ...g, gepackt: false, gepackt_vorgemerkt: true };
      });
      const effectiveOwnGruppeId = selectedProfile
        ? activeGruppeId ?? null
        : ownGruppeId ?? null;
      const willHide =
        resolvePauschalHidePacked(
          { ...fullItem, gruppen: nextGruppen },
          {
            multiGroupActive,
            pauschalGruppenFilter,
            filterGruppeId: effectiveOwnGruppeId,
            canConfirmVorgemerkt: !!canConfirmVorgemerkt,
            finalOnly: !!canConfirmVorgemerkt,
            allVacationGruppeIds,
          }
        ) === true;
      if (willHide) {
        const gruppeName = resolveGruppeName(
          gruppeId,
          gruppenMap,
          toggleGruppeEntry.gruppe_name
        );
        const undoAction = () => {
          if (onSetGruppePacked) {
            onSetGruppePacked(itemId, gruppeId, false);
          } else {
            onToggleGruppe?.(itemId, gruppeId, true);
          }
        };
        onShowToast(was, gruppeName, undoAction);
      }
    }
  };

  // Handle pauschal toggle
  const handlePauschalToggle = () => {
    if (!canTogglePauschal) return;
    if (
      usesGruppenCheckboxes &&
      onToggleGruppe &&
      toggleGruppeId &&
      toggleGruppeEntry &&
      canToggleOwnGruppeMain
    ) {
      handleGruppenMainToggle();
      return;
    }
    if (isVorgemerktPauschal && canConfirmVorgemerkt && onConfirmVorgemerkt) {
      if (hidePackedItems) requestHideAnimation();
      onConfirmVorgemerkt(id);
      return;
    }
    const wasUnpacked = !gepackt;
    const itemId = id;
    if (hidePackedItems && wasUnpacked) requestHideAnimation();
    onToggle(itemId);
    if (hidePackedItems && wasUnpacked && onShowToast) {
      const undoAction = () => {
        if (onSetPacked) {
          onSetPacked(itemId, false);
        } else {
          setTimeout(() => onToggle(itemId), 0);
        }
      };
      onShowToast(was, undefined, undoAction);
    }
  };

  const isVorgemerktPauschal = !!gepackt_vorgemerkt && !gepackt;
  const selectedTravelerVorgemerkt = selectedTravelerItem ? (!!selectedTravelerItem.gepackt_vorgemerkt && !selectedTravelerItem.gepackt) : false;

  // Handle individual toggle (for selected profile)
  const handleIndividualToggle = () => {
    if (selectedProfile) {
      if (selectedTravelerVorgemerkt && canConfirmVorgemerkt && onConfirmVorgemerkt) {
        if (hidePackedItems) requestHideAnimation();
        onConfirmVorgemerkt(id, selectedProfile);
        return;
      }
      const currentEffective = selectedTravelerItem ? effectivePacked(selectedTravelerItem.gepackt, selectedTravelerItem.gepackt_vorgemerkt) : false;
      const wasUnpacked = !currentEffective;
      const itemId = id;
      const profileId = selectedProfile;
      const currentStatus = currentEffective;
      if (hidePackedItems && wasUnpacked) requestHideAnimation();
      onToggleMitreisender(itemId, profileId, currentStatus);
      if (hidePackedItems && wasUnpacked && onShowToast) {
        const undoAction = () => {
          if (onSetMitreisenderPacked) {
            onSetMitreisenderPacked(itemId, profileId, false);
          } else {
            onToggleMitreisender(itemId, profileId, true);
          }
        }
        onShowToast(was, selectedTravelerItem?.mitreisender_name, undoAction)
      }
    }
  };

  // Handle "mark all" or "unmark all" toggle (for Zentral/Alle mode)
  const handleMarkAllToggle = () => {
    if (selectedProfile === null && mitreisenden_typ !== 'pauschal' && travelersForMarkAll.length > 0) {
      setShowMarkAllDialog(true);
    }
  };

  const confirmMarkAll = (selectedTravelerIds: string[]) => {
    if (onMarkAllConfirm) {
      onMarkAllConfirm(selectedTravelerIds);
    }
    setShowMarkAllDialog(false);
  };

  /** Alle Urlaubs-Mitreisenden – gleiche Kürzel-Logik wie Sidebar (Luca/Luisa → LC/LI) */
  const personInitialsContext = useMemo(
    () =>
      vacationMitreisende.length > 0
        ? vacationMitreisende.map((m) => m.name)
        : mitreisendeFuerPopover.map((m) => m.mitreisender_name),
    [vacationMitreisende, mitreisendeFuerPopover]
  );

  const renderPersonListPopoverContent = () => (
    <>
      <div className="px-3 pt-3 pb-0 bg-muted/30">
        <p className="text-xs font-semibold text-foreground">{t('packedPerPerson')}</p>
      </div>
      <ul className="max-h-48 overflow-y-auto py-1 pt-4">
        {mitreisendeFuerPopover.map((m) => {
          const packed = canConfirmVorgemerkt ? m.gepackt : (m.gepackt || !!m.gepackt_vorgemerkt);
          const vorgemerkt = !!m.gepackt_vorgemerkt && !m.gepackt;
          const canConfirmThis = vorgemerkt && canConfirmVorgemerkt && onConfirmVorgemerkt;
          return (
            <li
              key={m.mitreisender_id}
              className={cn(
                "flex items-center gap-2 px-3 py-2 text-sm",
                canConfirmThis && "cursor-pointer hover:bg-muted/50 active:bg-muted transition-colors"
              )}
              onClick={canConfirmThis ? () => {
                if (hidePackedItems) requestHideAnimation();
                onConfirmVorgemerkt(id, m.mitreisender_id);
              } : undefined}
              role={canConfirmThis ? "button" : undefined}
            >
              <Checkbox
                checked={packed || vorgemerkt}
                disabled
                className={cn(
                  "h-4 w-4 min-h-4 min-w-4 rounded-md border-2 border-gray-300 shrink-0 cursor-default",
                  packed && "data-[state=checked]:bg-primary data-[state=checked]:border-primary",
                  vorgemerkt && !packed && "data-[state=checked]:bg-[rgb(230,126,34)] data-[state=checked]:border-[rgb(230,126,34)]"
                )}
                aria-hidden
              />
              <span className={cn(
                "truncate",
                packed && "text-muted-foreground",
                vorgemerkt && "text-amber-700"
              )}>
                {m.mitreisender_name}
              </span>
              {vorgemerkt && canConfirmVorgemerkt && (
                <span className="text-xs text-amber-600 ml-auto shrink-0">{t('clickToConfirm')}</span>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );

  const travelersForMarkAll: TravelerForMarkAll[] = useMemo(() => {
    const list = mitreisendeRowsForScope;
    let rows: TravelerForMarkAll[];
    if (isScopeFullyPackedFinal) {
      rows = list
        .filter((m) => m.gepackt)
        .map((m) => ({
          id: m.mitreisender_id,
          name: m.mitreisender_name,
          isCurrentlyPacked: true,
        }));
    } else {
      rows = list
        .filter((m) => !m.gepackt)
        .map((m) => ({
          id: m.mitreisender_id,
          name: m.mitreisender_name,
          isCurrentlyPacked: false,
        }));
    }
    return sortMitreisendenZeilenNachStammdaten(rows, vacationMitreisende);
  }, [mitreisendeRowsForScope, vacationMitreisende, isScopeFullyPackedFinal]);

  // Hide if packed – sofort beim Laden/Tab-Wechsel, Animation nur nach Abhaken
  const tabContextChanged = packListTabKey !== lastPackListTabKeyRef.current;
  const skipRenderForHide =
    hidePackedActive &&
    !isExiting &&
    (hasExited ||
      (tabContextChanged && !allowHideAnimationRef.current) ||
      (previousShouldHideRef.current === 'init' && !allowHideAnimationRef.current));

  if (skipRenderForHide) {
    return null;
  }

  const isAusgemustert = isAusgemustertStatus(fullItem);
  const showAusgemustertHighlight = isAusgemustert && highlightAusgemustert;
  const ausgemustertHintInfo = isAusgemustert
    ? getAusgemustertHint(fullItem.ersetzt_durch_was, successorAlreadyOnList, {
        showRemoveHint: showAusgemustertHighlight,
      })
    : null;
  const ausgemustertHint = ausgemustertHintInfo
    ? t(`ausgemustertHint.${ausgemustertHintInfo.key}`, { name: ausgemustertHintInfo.name })
    : null;

  return (
    <>
      <div
        data-packing-item-id={id}
        data-ausgemustert={isAusgemustert ? 'true' : undefined}
        className={cn(
          "relative p-4 mb-3 bg-card rounded-xl border shadow-sm transition-colors duration-200 overflow-hidden box-border",
          isExiting && "animate-pack-item-out",
          !isExiting && justUpdated && "animate-pack-item-update",
          !isExiting && searchFocusHighlight && "ring-2 ring-[rgb(230,126,34)] border-[rgb(230,126,34)]/50",
          !isExiting && isPackedForOpacity && !isAusgemustert && "opacity-60",
          !bulkSelected && "border-subtle dark:border-white/10",
          showAusgemustertHighlight && !bulkSelected &&
            "border-red-400/80 bg-red-50 dark:border-red-500/60 dark:bg-red-950/35",
          bulkSelectionMode && bulkSelectable && !bulkSelected && "border-dashed border-primary/30",
          bulkSelected &&
            "border-primary/40 bg-[rgb(237,242,233)] dark:bg-[rgb(38,48,34)] hover:bg-[rgb(229,236,224)] dark:hover:bg-[rgb(42,52,38)]",
          !bulkSelected && !isExiting && !isPackedForOpacity && "hover:shadow-md",
          bulkSelectionMode && !bulkSelectable && "opacity-50 border-subtle dark:border-white/10",
          bulkSelectionMode && bulkSelectable && "touch-manipulation",
          bulkSelectable && !bulkSelectionMode && "[touch-action:manipulation]",
          "select-none [webkit-touch-callout:none]"
        )}
        onClick={handleBulkRowClick}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onContextMenu={handleContextMenu}
      >
        {bulkSelected && (
          <span
            className="pointer-events-none absolute inset-y-0 left-0 w-1 rounded-l-[10px] bg-primary"
            aria-hidden
          />
        )}
        {showAusgemustertHighlight && !bulkSelected && (
          <span
            className="pointer-events-none absolute inset-y-0 left-0 w-1 rounded-l-[10px] bg-red-500"
            aria-hidden
          />
        )}
        <div className="flex items-start space-x-3">
          {showBulkSelectCheckbox && (
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center" data-no-bulk-select>
              <button
                type="button"
                aria-pressed={bulkSelected}
                aria-label={bulkSelected ? t('deselect') : t('selectForBulk')}
                onClick={(e) => {
                  e.stopPropagation()
                  onBulkSelectionToggle?.()
                }}
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-full border-2 transition-colors',
                  bulkSelected
                    ? 'border-primary bg-primary text-white'
                    : 'border-primary/45 bg-card'
                )}
              >
                {bulkSelected ? (
                  <Check className="h-3.5 w-3.5" strokeWidth={3} aria-hidden />
                ) : (
                  <span className="h-2 w-2 rounded-full bg-primary/30" aria-hidden />
                )}
              </button>
            </div>
          )}
          {/* Checkbox logic based on mode - feste Größe mit flex-shrink-0 */}
          {!showBulkSelectCheckbox && mitreisenden_typ === 'pauschal' && !usesGruppenCheckboxes && (
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
              <Checkbox
                id={`item-${id}`}
                checked={effectivePacked(gepackt, gepackt_vorgemerkt)}
                onCheckedChange={handlePauschalToggle}
                className={cn(
                  "h-6 w-6 min-h-6 min-w-6 rounded-md border-2 border-gray-300",
                  isVorgemerktPauschal
                    ? "data-[state=checked]:bg-[rgb(230,126,34)] data-[state=checked]:border-[rgb(230,126,34)]"
                    : "data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                )}
              />
            </div>
          )}

          {!showBulkSelectCheckbox && mitreisenden_typ === 'pauschal' && usesGruppenCheckboxes && (
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
              <Checkbox
                id={`item-${id}`}
                checked={mainGruppenCheckboxChecked}
                disabled={!canToggleOwnGruppeMain}
                onCheckedChange={handleGruppenMainToggle}
                className={cn(
                  "h-6 w-6 min-h-6 min-w-6 rounded-md border-2 border-gray-300",
                  pauschalGruppenFilter === 'eigene' && ownGruppeVorgemerkt
                    ? "data-[state=checked]:bg-[rgb(230,126,34)] data-[state=checked]:border-[rgb(230,126,34)]"
                    : "data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                )}
              />
            </div>
          )}
          
          {!showBulkSelectCheckbox && mitreisenden_typ !== 'pauschal' && selectedProfile !== null && (
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
              <Checkbox
                id={`item-${id}`}
                checked={selectedTravelerItem ? effectivePacked(selectedTravelerItem.gepackt, selectedTravelerItem.gepackt_vorgemerkt) : false}
                onCheckedChange={handleIndividualToggle}
                className={cn(
                  "h-6 w-6 min-h-6 min-w-6 rounded-md border-2 border-gray-300",
                  selectedTravelerVorgemerkt
                    ? "data-[state=checked]:bg-[rgb(230,126,34)] data-[state=checked]:border-[rgb(230,126,34)]"
                    : "data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                )}
              />
            </div>
          )}

          {!showBulkSelectCheckbox && mitreisenden_typ !== 'pauschal' && selectedProfile === null && (
            <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center">
              <Checkbox
                id={`item-${id}`}
                checked={isFullyPackedFinal}
                onCheckedChange={handleMarkAllToggle}
                className="h-6 w-6 min-h-6 min-w-6 rounded-md border-2 border-gray-300 data-[state=checked]:bg-primary data-[state=checked]:border-primary"
              />
            </div>
          )}
          
          <div className="flex-grow min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <label
                htmlFor={`item-${id}`}
                className={cn(
                  "text-sm font-medium leading-none cursor-pointer transition-colors",
                  (selectedProfile === null && mitreisenden_typ !== 'pauschal' ? isFullyPackedFinal : isFullyPacked)
                    ? 'line-through text-muted-foreground'
                    : 'text-foreground'
                )}
              >
                {was}{' '}
                {(() => {
                  // Ermittele die anzuzeigende Anzahl:
                  //  - Person-Profil: persönliche anzahl (Fallback auf pe.anzahl)
                  //  - Alle-Profil & Pauschal: pe.anzahl
                  //  - Alle-Profil & Mehrpersonen-Eintrag: keine Anzeige
                  //    (die Zahl wäre entweder ein Default oder eine Summe und in
                  //     beiden Fällen in dieser Sicht irreführend).
                  if (!selectedProfile && mitreisenden_typ !== 'pauschal') return ''
                  const anzahlZuZeigen = selectedProfile && selectedTravelerItem?.anzahl != null
                    ? selectedTravelerItem.anzahl
                    : anzahl
                  return anzahlZuZeigen > 1 ? t('quantity', { count: anzahlZuZeigen }) : ''
                })()}
              </label>
              {isTemporaer && (
                <span
                  className="flex-shrink-0 text-muted-foreground"
                  title={t('tempOnly')}
                  role="img"
                  aria-label={t('tempOnly')}
                >
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                </span>
              )}
              {isAusgemustert && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold shrink-0',
                    showAusgemustertHighlight
                      ? 'bg-red-600 text-white dark:bg-red-500'
                      : 'bg-muted text-muted-foreground'
                  )}
                  title={
                    showAusgemustertHighlight
                      ? t('ausgemustertActive')
                      : t('ausgemustertHistoric')
                  }
                >
                  {showAusgemustertHighlight && (
                    <AlertTriangle className="h-3 w-3" aria-hidden />
                  )}
                  {t('ausgemustert')}
                </span>
              )}
              {multiGroupActive &&
                mitreisenden_typ === 'pauschal' &&
                (!showGruppenChipsRow || assignedGroupsForChipsRow.length === 0) && (
                <PauschalGruppeBadge
                  item={fullItem}
                  gruppenMap={gruppenMap}
                  ownGruppeId={ownGruppeId}
                  expandAllGroups={pauschalGruppenFilter === 'alle'}
                  highlightOwnGruppe={pauschalGruppenFilter === 'alle'}
                  onClick={
                    canEditPauschalEntries && onOpenAssignment
                      ? () => onOpenAssignment(fullItem)
                      : undefined
                  }
                />
              )}
            </div>
            
            {(ausgemustertHint || details) && (
              <p className="text-xs text-muted-foreground mt-1.5">
                {ausgemustertHint && (
                  <span
                    className={cn(
                      showAusgemustertHighlight
                        ? 'font-medium text-red-700 dark:text-red-300'
                        : 'text-muted-foreground'
                    )}
                  >
                    {ausgemustertHint}
                  </span>
                )}
                {ausgemustertHint && details ? ' ' : null}
                {details}
              </p>
            )}
            {bemerkung && <p className="text-xs text-accent mt-1.5">{'📝 '}{bemerkung}</p>}

            {showGruppenChipsRow && assignedGroupsForChipsRow.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-x-1 gap-y-1">
                {assignedGroupsForChipsRow.map((g) => {
                  const gruppeEntry = (fullItem.gruppen ?? []).find(
                    (entry) => entry.gruppe_id === g.id
                  );
                  const showPackStatus =
                    usesGruppenCheckboxes || pauschalModus === 'einmal';
                  const packed = gruppeEntry
                    ? canConfirmVorgemerkt
                      ? gruppeEntry.gepackt
                      : gruppeEntry.gepackt || !!gruppeEntry.gepackt_vorgemerkt
                    : pauschalModus === 'einmal'
                      ? canConfirmVorgemerkt
                        ? gepackt
                        : effectivePacked(gepackt, gepackt_vorgemerkt)
                      : false;
                  const vorgemerkt = gruppeEntry
                    ? !!gruppeEntry.gepackt_vorgemerkt && !gruppeEntry.gepackt
                    : pauschalModus === 'einmal'
                      ? !!gepackt_vorgemerkt && !gepackt
                      : false;
                  const canOpenAssignment =
                    canEditPauschalEntries && !!onOpenAssignment;
                  const chipClassName = cn(
                    'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors shrink-0',
                    g.id === ownGruppeId
                      ? 'border-primary/50 bg-primary/5 text-brand-heading dark:text-green-300 font-semibold'
                      : 'border-primary/40 bg-primary/10 text-brand-heading dark:text-green-300',
                    canOpenAssignment && 'cursor-pointer hover:bg-muted/50 active:scale-[0.98]'
                  );
                  const chipContent = (
                    <>
                      {showPackStatus && (
                        <span
                          aria-hidden
                          className={cn(
                            'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border-2 border-gray-300',
                            (packed || vorgemerkt) &&
                              (vorgemerkt
                                ? 'border-[rgb(230,126,34)] bg-[rgb(230,126,34)] text-white'
                                : 'border-primary bg-primary text-white')
                          )}
                        >
                          {(packed || vorgemerkt) && (
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          )}
                        </span>
                      )}
                      <span className="leading-none">{g.name}</span>
                    </>
                  );

                  if (canOpenAssignment) {
                    return (
                      <button
                        key={g.id}
                        type="button"
                        title={g.name}
                        onClick={() => onOpenAssignment(fullItem)}
                        className={chipClassName}
                      >
                        {chipContent}
                      </button>
                    );
                  }

                  return (
                    <span key={g.id} className={chipClassName} title={g.name}>
                      {chipContent}
                    </span>
                  );
                })}
              </div>
            )}
            
            {/* Status indicator based on mode */}
            {mitreisenden_typ !== 'pauschal' && (
              <div className="mt-1.5">
                {selectedProfile !== null && selectedTravelerItem && (
                  <span className="text-xs text-muted-foreground">
                    {t('forPerson', { name: selectedTravelerItem.mitreisender_name })}
                  </span>
                )}
                {selectedProfile === null && mitreisendeRowsForUi.length > 0 && (
                  <Popover open={personListPopoverOpen} onOpenChange={setPersonListPopoverOpen}>
                    {showPersonStatusAsPopover ? (
                      <>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="text-xs text-accent font-medium hover:underline focus:outline-none focus:ring-2 focus:ring-primary/20 rounded px-1 -mx-1"
                          >
                            {t('personCount', {
                              packed: canConfirmVorgemerkt ? packedCountFinal : packedCount,
                              total: totalCount,
                            })}
                            {canConfirmVorgemerkt && vorgemerktNames.length > 0 &&
                              t('toCheck', { names: vorgemerktNames.join(', ') })}
                          </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64 p-0" align="start">
                          {renderPersonListPopoverContent()}
                        </PopoverContent>
                      </>
                    ) : (
                      <>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            className="inline-flex flex-wrap items-center gap-x-1 gap-y-1 text-left rounded px-0.5 -mx-0.5 focus:outline-none focus:ring-2 focus:ring-primary/20"
                            aria-label={t('showPersonStatus')}
                          >
                            {mitreisendeFuerPopover.map((m) => {
                              const packed = canConfirmVorgemerkt ? m.gepackt : (m.gepackt || !!m.gepackt_vorgemerkt);
                              const vorgemerkt = !!m.gepackt_vorgemerkt && !m.gepackt;
                              const initials = getInitials(m.mitreisender_name, personInitialsContext);
                              return (
                                <span
                                  key={m.mitreisender_id}
                                  className="inline-flex items-center gap-1 w-10 shrink-0"
                                  title={m.mitreisender_name}
                                >
                                  <span
                                    className={cn(
                                      "inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border-2 border-gray-300",
                                      (packed || vorgemerkt) &&
                                        (vorgemerkt
                                          ? "border-[rgb(230,126,34)] bg-[rgb(230,126,34)] text-white"
                                          : "border-primary bg-primary text-white")
                                    )}
                                    aria-hidden
                                  >
                                    {(packed || vorgemerkt) && (
                                      <Check className="h-2.5 w-2.5" strokeWidth={3} />
                                    )}
                                  </span>
                                  <span className="text-[10px] font-semibold leading-none text-left shrink-0 text-muted-foreground">
                                    {initials}
                                  </span>
                                </span>
                              );
                            })}
                          </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-64 p-0" align="start">
                          {renderPersonListPopoverContent()}
                        </PopoverContent>
                      </>
                    )}
                  </Popover>
                )}
              </div>
            )}
          </div>

          {/* Transport-Icons und Three-dot menu */}
          <div className="flex items-center gap-0.5 flex-shrink-0">
            {displayTransports.length > 0 && (
              <span className="inline-flex items-center gap-0.5 px-0.5">
                {displayTransports.map((tv) => (
                  <TransportIcon
                    key={tv.id}
                    icon={tv.icon}
                    name={tv.name}
                  />
                ))}
              </span>
            )}
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <Button aria-label={tc('moreActions')}
                variant="ghost"
                size="icon"
                data-no-bulk-long-press
                className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-accent/10"
              >
                <MoreVertical className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canConfirmVorgemerkt && onRemoveVorgemerkt && (isVorgemerktPauschal || selectedTravelerVorgemerkt) && (
                <DropdownMenuItem
                  onSelect={() => {
                    setMenuOpen(false)
                    onRemoveVorgemerkt(id, selectedTravelerVorgemerkt ? selectedProfile ?? undefined : undefined)
                  }}
                >
                  <RotateCcw className="h-4 w-4 mr-2" />
                  {t('removeVorgemerkt')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() => {
                  setMenuOpen(false)
                  onEdit(fullItem)
                }}
              >
                <Edit2 className="h-4 w-4 mr-2 shrink-0" />
                <span className="flex-1">{tc('edit')}</span>
                {(() => {
                  const personEntry = selectedProfile
                    ? fullItem.mitreisende?.find((m) => m.mitreisender_id === selectedProfile)
                    : undefined
                  const hasWeightOverride =
                    !isTemporaer &&
                    (selectedProfile && mitreisenden_typ !== 'pauschal'
                      ? personEntry?.einzelgewicht_override != null &&
                        personEntry.einzelgewicht_override > 0
                      : fullItem.einzelgewicht_override != null &&
                        fullItem.einzelgewicht_override > 0)
                  if (!hasWeightOverride) return null
                  return (
                  <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400 ml-2 shrink-0">
                    {t('weightOverride')}
                  </span>
                  )
                })()}
              </DropdownMenuItem>
              {isAusgemustert &&
                fullItem.ersetzt_durch_id &&
                fullItem.ersetzt_durch_was &&
                !successorAlreadyOnList &&
                onReplaceWithSuccessor && (
                <DropdownMenuItem
                  onSelect={() => {
                    setMenuOpen(false)
                    onReplaceWithSuccessor(fullItem)
                  }}
                >
                  <ArrowRightLeft className="h-4 w-4 mr-2 shrink-0" />
                  {t('replaceWith', { name: fullItem.ersetzt_durch_was })}
                </DropdownMenuItem>
              )}
              {!(selectedProfile && mitreisenden_typ === 'pauschal' && !isTemporaer && !canEditPauschalEntries) && (
                <DropdownMenuItem 
                  onSelect={() => {
                    setMenuOpen(false)
                    onDelete(id, selectedProfile)
                  }}
                  className="text-destructive focus:text-destructive"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {tc('delete')}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
          </div>
        </div>
      </div>

      {/* Mark All Confirmation Dialog */}
      {travelersForMarkAll.length > 0 && (
        <MarkAllConfirmationDialog
          isOpen={showMarkAllDialog}
          onClose={() => setShowMarkAllDialog(false)}
          onConfirm={confirmMarkAll}
          _itemName={was}
          itemName={was}
          travelers={travelersForMarkAll}
          isUnmarkMode={isFullyPackedFinal}
        />
      )}
    </>
  );
};

