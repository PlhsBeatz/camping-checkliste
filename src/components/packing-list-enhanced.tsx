'use client'

import { useTranslations } from 'next-intl';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCheck, Clock, ChevronRight, Search, X } from "lucide-react";
import { useId, useMemo, useState, useEffect, useLayoutEffect, useRef, useCallback, type MutableRefObject, type ReactNode } from "react";
import {
  PackingItem as DBPackingItem,
  type Mitreisender,
  type TransportVehicle,
} from '@/lib/db/types';
import { MarkAllConfirmationDialog, type TravelerForMarkAll } from "./mark-all-confirmation-dialog";
import { UndoToast } from "./undo-toast";
import { BrandEmptyState } from "@/components/brand-empty-state";
import {
  EMPTY_ILLUSTRATION_CLASS,
  PacklistSearchEmptyIllustration,
  SuccessEmptyIllustration,
} from "@/components/brand-empty-illustrations";
import { Input } from "@/components/ui/input";
import { cn, getInitials } from "@/lib/utils";
import {
  DEFAULT_USER_COLOR_BG,
  getMitreisenderAvatarStyle,
  getMitreisenderBackgroundColor,
  USER_COLORS,
} from "@/lib/user-colors";
import { BRAND_GREEN_RGB } from "@/lib/brand-colors";
import { sortMitreisendeNachRolleUndName } from "@/lib/mitreisenden-sort";
import type { ShowPackListUndoToast } from '@/lib/packing-delete-undo';
import { buildPackProfileGroups } from '@/lib/pack-profile-groups';
import { PackProfileGroupOverviewList } from '@/components/pack-profile-person-groups';
import { BulkSelectionBar } from '@/components/bulk-selection-bar';
import { BulkPackingEditModal, type BulkPackingPatch } from '@/components/bulk-packing-edit-modal';
import { BulkPackingDeleteDialog } from '@/components/bulk-packing-delete-dialog';
import {
  classifyBulkDeleteSemantics,
  collectBulkScopeTravelers,
  computeBulkEditFieldDefaults,
  getBulkEditBemerkungMode,
  needsBulkPersonSelection,
} from '@/lib/bulk-packing-profile';
import {
  PauschalGruppeAssignmentModal,
  type PauschalGruppenAssignmentPayload,
} from '@/components/pauschal-gruppe-assignment-modal';
import {
  getVacationGruppeIds,
  getVacationGruppenMap,
  hasMultipleVacationGroups,
  isPauschalGruppenFeatureActive,
  snapshotPauschalGruppenAssignment,
  type PauschalGruppenFilter,
} from '@/lib/pauschal-gruppen';

import {
  isItemFullyPackedForProfile,
  matchesPacklistSearchQuery,
  isAusgemustertStatus,
} from '@/lib/packlist-visibility';
import { PackingItem } from '@/components/packing-list/packing-item-row';
import { TabZaehler } from '@/components/packing-list/tab-zaehler';
import { useTabWechsel } from '@/components/packing-list/use-tab-wechsel';
import { ZEILE_ZU_MS } from '@/components/einklapp-zeile';
import { useNachlauf } from '@/hooks/use-nachlauf';
import type { FremdeAenderungen } from '@/lib/packing-fremde-aenderungen';
import { AbreisetagHinweis } from '@/components/packing-list/abreisetag-hinweis';
import {
  filterAbreisetagItems,
  filterPersonAssignedItems,
  filterVisibleItemsForProfile,
  type VisibleItemsFilterOpts,
} from '@/components/packing-list/visible-items';
import { zaehlePackstand } from '@/components/packing-list/packstand';
import { RAHMEN_BREITE } from '@/components/page-shell';
import { useAdaptiveStickyTop } from '@/hooks/use-adaptive-sticky-top';

interface PackingListProps {
  items: DBPackingItem[];
  /** Gerade von anderen Geräten geänderte Einträge – werden kurz hervorgehoben */
  fremdeAenderungen?: FremdeAenderungen;
  onToggle: (id: string) => void;
  onSetPacked?: (id: string, gepackt: boolean) => void;
  onSetMitreisenderPacked?: (packingItemId: string, mitreisenderId: string, gepackt: boolean) => void;
  onSetGruppePacked?: (packingItemId: string, gruppeId: string, gepackt: boolean) => void;
  onToggleMitreisender: (packingItemId: string, mitreisenderId: string, currentStatus: boolean) => void;
  onToggleMultipleMitreisende: (packingItemId: string, updates: Array<{ mitreisenderId: string; newStatus: boolean }>) => void;
  onEdit: (item: DBPackingItem) => void;
  /** id + optional mitreisenderId: bei Profil-Ansicht nur diesen Mitreisenden entfernen */
  onDelete: (id: string, forMitreisenderId?: string | null) => void;
  onReplaceWithSuccessor?: (item: DBPackingItem) => void;
  onConfirmVorgemerkt?: (packingItemId: string, mitreisenderId?: string) => void;
  onRemoveVorgemerkt?: (packingItemId: string, mitreisenderId?: string) => void;
  canConfirmVorgemerkt?: boolean;
  canEditPauschalEntries?: boolean;
  isChildView?: boolean;
  selectedProfile: string | null;
  hidePackedItems: boolean;
  listDisplayMode: 'alles' | 'packliste';
  onOpenSettings: () => void;
  vacationMitreisende?: Mitreisender[];
  transportVehicles?: TransportVehicle[];
  /** Im Packprofil sichtbare Mitreisende (Berechtigungen) */
  visiblePackProfileMitreisende?: Mitreisender[];
  /** Eigene Reisegruppe – für gruppierte Personen-Übersicht */
  ownGruppeId?: string | null;
  /** Scope für Modus „Zentral / Alle“ (Admin: alle am Urlaub) */
  packProfileScopeMitreisende?: Mitreisender[];
  /** Farbe des gewählten Packprofils (Mitreisender) für Fortschrittsbalken „nur eigene“ */
  selectedProfileColor?: string | null;
  /** Urlaubs-Abreisedatum (abfahrtdatum ?? startdatum) – für erst_abreisetag_gepackt */
  abreiseDatum?: string | null;
  /** Sidebar-Suche: sichtbare Liste auf Treffer einengen */
  searchQuery?: string;
  /** Suche ändern/leeren (z. B. Empty State, wenn Sidebar zugeklappt) */
  onSearchQueryChange?: (query: string) => void;
  /** Nach Sidebar-Treffer: Eintrag kurz hervorheben und hinscrollen */
  focusItemId?: string | null;
  onFocusItemHandled?: () => void;
  /** Callback wenn sich die sichtbare Kategorie ändert (für Add-Dialog-Scroll) */
  onScrollContextChange?: (ctx: { mainCategory: string; category: string } | null) => void;
  /** Admin: andere Packprofile wählbar – bei „alles gepackt“ im Profil ggf. Team-Übersicht */
  canSelectOtherProfiles?: boolean;
  /** Wechsel in ein anderes Packprofil (z. B. aus Team-Übersicht) */
  onProfileChange?: (profileId: string) => void;
  /** Aktive Hauptkategorie (vom Parent gesteuert – bleibt über Reconnect erhalten) */
  activeMainCategory?: string;
  onActiveMainCategoryChange?: (mainCategory: string) => void;
  pauschalGruppenFilter?: PauschalGruppenFilter;
  onPauschalGruppenFilterChange?: (filter: PauschalGruppenFilter) => void;
  onSetPauschalGruppen?: (packingItemId: string, payload: PauschalGruppenAssignmentPayload) => void;
  onBulkSetPauschalGruppen?: (packingItemIds: string[], payload: PauschalGruppenAssignmentPayload) => void;
  onBulkUpdatePackingItems?: (packingItemIds: string[], patch: BulkPackingPatch, selectedPersonIds?: string[]) => Promise<boolean>;
  onBulkDeletePackingItems?: (
    packingItemIds: string[],
    selectedPersonIds?: string[]
  ) => Promise<boolean | { ok: boolean; undo?: { message: string; action: () => void } }>;
  beforeBulkEdit?: (itemIds: string[], proceed: () => void) => void;
  beforeBulkDelete?: (itemIds: string[], proceed: () => void) => void;
  beforeBulkAssign?: (itemIds: string[], proceed: () => void) => void;
  onBulkSelectionModeChange?: (active: boolean) => void;
  onToggleGruppe?: (packingItemId: string, gruppeId: string, currentStatus: boolean) => void;
  isAdmin?: boolean;
  /**
   * Starke rote Ausgemustert-Hervorhebung (Kartenhintergrund, Balken).
   * In vergangenen Urlauben auf false setzen – Kennzeichnung bleibt, wirkt aber ruhiger.
   */
  highlightAusgemustert?: boolean;
  /** Parent kann Undo-Toast auslösen (z. B. nach Löschen in page.tsx) */
  showUndoToastRef?: MutableRefObject<ShowPackListUndoToast | null>;
  /** Karten rechts neben der Liste (ab `xl`), laufen beim Scrollen mit */
  randspalte?: ReactNode;
}

export function PackingList({
  items,
  fremdeAenderungen,
  onToggle,
  onSetPacked,
  onSetMitreisenderPacked,
  onSetGruppePacked,
  onToggleMitreisender,
  onToggleMultipleMitreisende,
  onEdit,
  onDelete,
  onReplaceWithSuccessor,
  onConfirmVorgemerkt,
  onRemoveVorgemerkt,
  canConfirmVorgemerkt,
  canEditPauschalEntries = false,
  isChildView: _isChildView = false,
  selectedProfile,
  hidePackedItems,
  listDisplayMode,
  onOpenSettings: _onOpenSettings,
  vacationMitreisende = [],
  visiblePackProfileMitreisende,
  ownGruppeId = null,
  packProfileScopeMitreisende,
  transportVehicles = [],
  selectedProfileColor = null,
  abreiseDatum,
  searchQuery = '',
  onSearchQueryChange,
  focusItemId = null,
  onFocusItemHandled,
  onScrollContextChange,
  canSelectOtherProfiles = false,
  onProfileChange,
  activeMainCategory: activeMainCategoryProp,
  onActiveMainCategoryChange,
  pauschalGruppenFilter = 'alle',
  onPauschalGruppenFilterChange,
  onSetPauschalGruppen,
  onBulkSetPauschalGruppen,
  onBulkUpdatePackingItems,
  onBulkDeletePackingItems,
  beforeBulkEdit,
  beforeBulkDelete,
  beforeBulkAssign,
  onBulkSelectionModeChange,
  onToggleGruppe,
  isAdmin = false,
  highlightAusgemustert = true,
  randspalte,
  showUndoToastRef,
}: PackingListProps) {
  const [assignmentItemId, setAssignmentItemId] = useState<string | null>(null);
  const [bulkSelectionMode, setBulkSelectionMode] = useState(false);
  const [bulkSelectedIds, setBulkSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkAssignOpen, setBulkAssignOpen] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);
  const [bulkPersonsDialog, setBulkPersonsDialog] = useState<{
    mode: 'edit' | 'delete';
    travelers: TravelerForMarkAll[];
  } | null>(null);
  const [bulkSelectedPersonIds, setBulkSelectedPersonIds] = useState<string[] | null>(null);
  const assignmentItem = useMemo(
    () => (assignmentItemId ? items.find((i) => i.id === assignmentItemId) ?? null : null),
    [assignmentItemId, items]
  );
  const t = useTranslations('packliste.list');
  const tp = useTranslations('packliste.profile');
  const tc = useTranslations('common');
  const tm = useTranslations('mitreisende');
  const [undoToast, setUndoToast] = useState<{
    visible: boolean;
    itemName: string;
    message?: string;
    action: () => void;
  } | null>(null);

  useEffect(() => {
    if (!showUndoToastRef) return;
    showUndoToastRef.current = (opts) => {
      setUndoToast({
        visible: true,
        itemName: opts.itemName ?? '',
        message: opts.message,
        action: opts.action,
      });
    };
    return () => {
      showUndoToastRef.current = null;
    };
  }, [showUndoToastRef]);

  const [internalActiveMainCategory, setInternalActiveMainCategory] = useState('');
  const activeMainCategory =
    activeMainCategoryProp !== undefined ? activeMainCategoryProp : internalActiveMainCategory;
  const setActiveMainCategory = useCallback(
    (category: string) => {
      if (onActiveMainCategoryChange) onActiveMainCategoryChange(category);
      else setInternalActiveMainCategory(category);
    },
    [onActiveMainCategoryChange]
  );
  const [firstVisibleCategory, setFirstVisibleCategory] = useState<string>('');
  const [tabsScrollbarVisible, setTabsScrollbarVisible] = useState(false);
  // Radix baut Tab-IDs aus dem Wert (Hauptkategorie-Titel) – Leerzeichen ergäben ungültige
  // ARIA-Verweise (aria-controls/aria-labelledby). Deshalb eigene, ID-sichere Kennungen.
  const tabIdBase = useId();
  const tabIdFor = useCallback(
    (kind: 'trigger' | 'content', value: string) =>
      `${tabIdBase}-${kind}-${value.replace(/[^A-Za-z0-9_-]/g, (c) => `_${c.charCodeAt(0).toString(36)}`)}`,
    [tabIdBase]
  );
  /** Im Packprofil einer Person mit Berechtigung Pauschal: Umschaltung Fortschritt „alle berechtigten“ vs. „nur eigene“. Kein Button – Klick auf Balken. */
  const [progressBarMode, setProgressBarMode] = useState<'all' | 'own'>('all');
  const tabsScrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabsScrollContainerRef = useRef<HTMLDivElement | null>(null);
  const categoryRefsMap = useRef<Map<string, HTMLDivElement | null>>(new Map());
  const contentTouchStart = useRef<{ x: number; y: number } | null>(null);

  const profileGroups = useMemo(
    () => buildPackProfileGroups(vacationMitreisende, ownGruppeId, tm('noHousehold')),
    [vacationMitreisende, ownGruppeId, tm]
  );
  const multiGroupActive = useMemo(
    () => hasMultipleVacationGroups(vacationMitreisende),
    [vacationMitreisende]
  );
  const gruppenMap = useMemo(
    () => getVacationGruppenMap(vacationMitreisende),
    [vacationMitreisende]
  );
  const allVacationGruppeIdsForList = useMemo(
    () => getVacationGruppeIds(vacationMitreisende),
    [vacationMitreisende]
  );
  const vacationGroupsForSheet = useMemo(() => {
    const groups: Array<{ id: string; name: string; members: Mitreisender[] }> = [];
    if (profileGroups.ownGroup.length > 0 && ownGruppeId) {
      groups.push({ id: ownGruppeId, name: gruppenMap.get(ownGruppeId) ?? tp('ownGroup'), members: profileGroups.ownGroup });
    }
    for (const g of profileGroups.otherGroups) {
      groups.push(g);
    }
    return groups;
  }, [profileGroups, ownGruppeId, gruppenMap, tp]);
  const unassignedPauschalItems = useMemo(
    () => (multiGroupActive ? items.filter((i) => isPauschalGruppenFeatureActive(i, vacationMitreisende) && (i.pauschal_gruppen_modus ?? 'einmal') === 'offen') : []),
    [items, multiGroupActive, vacationMitreisende]
  );

  const isBulkAssignableItem = useCallback(
    (item: DBPackingItem) =>
      multiGroupActive &&
      canEditPauschalEntries &&
      item.mitreisenden_typ === 'pauschal',
    [multiGroupActive, canEditPauschalEntries]
  );

  const showBulkAssignUi =
    multiGroupActive && canEditPauschalEntries && !!onBulkSetPauschalGruppen;

  const showBulkSelectionUi = !!(
    onBulkUpdatePackingItems ||
    onBulkDeletePackingItems ||
    showBulkAssignUi
  );

  const bulkSelectedItems = useMemo(
    () => items.filter((i) => bulkSelectedIds.has(i.id)),
    [items, bulkSelectedIds]
  );

  const allSelectedBulkAssignable = useMemo(
    () =>
      bulkSelectedIds.size > 0 &&
      bulkSelectedItems.every((item) => isBulkAssignableItem(item)),
    [bulkSelectedIds.size, bulkSelectedItems, isBulkAssignableItem]
  );

  const packProfileScopeIdSet = useMemo(() => {
    const scope = packProfileScopeMitreisende ?? vacationMitreisende;
    return new Set(scope.map((m) => m.id));
  }, [packProfileScopeMitreisende, vacationMitreisende]);

  const bulkNeedsPersonPicker = useMemo(
    () => needsBulkPersonSelection(bulkSelectedItems, selectedProfile),
    [bulkSelectedItems, selectedProfile]
  );

  const bulkScopeTravelers = useMemo(
    () =>
      collectBulkScopeTravelers(
        bulkSelectedItems,
        packProfileScopeIdSet,
        packProfileScopeMitreisende ?? vacationMitreisende
      ),
    [bulkSelectedItems, packProfileScopeIdSet, packProfileScopeMitreisende, vacationMitreisende]
  );

  const bulkEditFieldDefaults = useMemo(
    () =>
      computeBulkEditFieldDefaults(
        bulkSelectedItems,
        selectedProfile,
        packProfileScopeIdSet,
        bulkSelectedPersonIds
      ),
    [bulkSelectedItems, selectedProfile, packProfileScopeIdSet, bulkSelectedPersonIds]
  );

  const bulkEditBemerkungMode = useMemo(
    () =>
      getBulkEditBemerkungMode(
        bulkSelectedItems,
        selectedProfile,
        packProfileScopeIdSet,
        bulkSelectedPersonIds
      ),
    [bulkSelectedItems, selectedProfile, packProfileScopeIdSet, bulkSelectedPersonIds]
  );

  const bulkDeleteSemantics = useMemo(
    () =>
      classifyBulkDeleteSemantics(
        bulkSelectedItems,
        selectedProfile,
        packProfileScopeIdSet,
        bulkSelectedPersonIds
      ),
    [bulkSelectedItems, selectedProfile, packProfileScopeIdSet, bulkSelectedPersonIds]
  );

  const exitBulkSelection = useCallback(() => {
    setBulkSelectionMode(false);
    setBulkSelectedIds(new Set());
    setBulkAssignOpen(false);
    setBulkEditOpen(false);
    setBulkDeleteOpen(false);
    setBulkPersonsDialog(null);
    setBulkSelectedPersonIds(null);
  }, []);

  const startBulkSelection = useCallback((itemId: string) => {
    setBulkSelectionMode(true);
    setBulkSelectedIds(new Set([itemId]));
  }, []);

  const toggleBulkSelection = useCallback((itemId: string) => {
    setBulkSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      if (next.size === 0) setBulkSelectionMode(false);
      return next;
    });
  }, []);

  const startBulkEditFlow = useCallback(() => {
    if (bulkSelectedIds.size === 0) return;
    const ids = [...bulkSelectedIds];
    const openEdit = () => {
      setBulkSelectedPersonIds(null);
      if (bulkNeedsPersonPicker && bulkScopeTravelers.length > 0) {
        setBulkPersonsDialog({ mode: 'edit', travelers: bulkScopeTravelers });
        return;
      }
      setBulkEditOpen(true);
    };
    if (beforeBulkEdit) beforeBulkEdit(ids, openEdit);
    else openEdit();
  }, [bulkSelectedIds, bulkNeedsPersonPicker, bulkScopeTravelers, beforeBulkEdit]);

  const startBulkDeleteFlow = useCallback(() => {
    if (bulkSelectedIds.size === 0) return;
    const ids = [...bulkSelectedIds];
    const openDelete = () => {
      setBulkSelectedPersonIds(null);
      if (bulkNeedsPersonPicker && bulkScopeTravelers.length > 0) {
        setBulkPersonsDialog({ mode: 'delete', travelers: bulkScopeTravelers });
        return;
      }
      setBulkDeleteOpen(true);
    };
    if (beforeBulkDelete) beforeBulkDelete(ids, openDelete);
    else openDelete();
  }, [bulkSelectedIds, bulkNeedsPersonPicker, bulkScopeTravelers, beforeBulkDelete]);

  const handleBulkPersonsConfirm = useCallback(
    (selectedTravelerIds: string[]) => {
      if (!bulkPersonsDialog) return;
      setBulkSelectedPersonIds(selectedTravelerIds);
      const mode = bulkPersonsDialog.mode;
      setBulkPersonsDialog(null);
      if (mode === 'edit') setBulkEditOpen(true);
      else setBulkDeleteOpen(true);
    },
    [bulkPersonsDialog]
  );

  useEffect(() => {
    onBulkSelectionModeChange?.(bulkSelectionMode);
  }, [bulkSelectionMode, onBulkSelectionModeChange]);

  useEffect(() => {
    if (!bulkSelectionMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') exitBulkSelection();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [bulkSelectionMode, exitBulkSelection]);

  useEffect(() => {
    exitBulkSelection();
  }, [selectedProfile, pauschalGruppenFilter, exitBulkSelection]);

  const ownGroupMitreisende = profileGroups.ownGroup;
  const packedGegenstandIds = useMemo(() => {
    const ids = new Set<string>()
    for (const item of items) {
      if (item.gegenstand_id) ids.add(item.gegenstand_id)
    }
    return ids
  }, [items])

  /** Farben der Personen-Badges – gleiche Reihenfolge wie die Avatare im Packprofil */
  const personFarben = useMemo(
    () => new Map(ownGroupMitreisende.map((m, i) => [m.id, getMitreisenderAvatarStyle(m, i)])),
    [ownGroupMitreisende]
  );

  const effectiveScopeMitreisende = useMemo(
    () =>
      selectedProfile === null
        ? (packProfileScopeMitreisende ?? vacationMitreisende)
        : vacationMitreisende,
    [selectedProfile, packProfileScopeMitreisende, vacationMitreisende]
  );

  const [scrollBereich, setScrollBereich] = useState<HTMLElement | null>(null);
  const { wechselLaeuft, starteWechsel, listenProps } = useTabWechsel(activeMainCategory, scrollBereich);
  const [randspalteEl, setRandspalteEl] = useState<HTMLElement | null>(null);
  const randspalteTop = useAdaptiveStickyTop(randspalteEl, 24, 24, scrollBereich);

  const alleScopeIds = useMemo((): Set<string> | null | undefined => {
    if (selectedProfile !== null) return undefined;
    if (!packProfileScopeMitreisende) return null;
    if (
      packProfileScopeMitreisende.length >= vacationMitreisende.length &&
      vacationMitreisende.length > 0
    ) {
      return null;
    }
    return new Set(packProfileScopeMitreisende.map((m) => m.id));
  }, [selectedProfile, packProfileScopeMitreisende, vacationMitreisende]);

  useEffect(() => {
    return () => {
      if (tabsScrollTimeoutRef.current) clearTimeout(tabsScrollTimeoutRef.current);
    };
  }, []);

  // Beim Wechsel des Packprofils Fortschritts-Modus auf „alle berechtigten“ zurücksetzen
  useEffect(() => {
    setProgressBarMode('all');
  }, [selectedProfile]);

  const visibleItemsFilterOpts = useMemo((): VisibleItemsFilterOpts => ({
    listDisplayMode,
    abreiseDatum,
    keepAusgemustertVisible: highlightAusgemustert,
    canEditPauschalEntries,
    vacationMitreisende: effectiveScopeMitreisende,
    alleScopeIds,
    pauschalGruppenFilter,
    multiGroupActive,
    ownGruppeId,
  }), [listDisplayMode, abreiseDatum, highlightAusgemustert, canEditPauschalEntries, effectiveScopeMitreisende, alleScopeIds, pauschalGruppenFilter, multiGroupActive, ownGruppeId]);

  const searchQueryTrimmed = searchQuery.trim();
  const searchActive = searchQueryTrimmed.length >= 1;

  const profileVisibleItems = useMemo(
    () => filterVisibleItemsForProfile(items, selectedProfile, visibleItemsFilterOpts),
    [items, selectedProfile, visibleItemsFilterOpts]
  );

  const visibleItems = useMemo(() => {
    if (!searchActive) return profileVisibleItems;
    return profileVisibleItems.filter((item) =>
      matchesPacklistSearchQuery(item, searchQueryTrimmed)
    );
  }, [profileVisibleItems, searchActive, searchQueryTrimmed]);

  /** Während der Suche leer: Ausgeblendete Treffer nennt die Suche selbst, mit Grund */
  const abreisetagItems = useMemo(
    () => (searchActive ? [] : filterAbreisetagItems(items, selectedProfile, visibleItemsFilterOpts)),
    [items, selectedProfile, visibleItemsFilterOpts, searchActive]
  );
  const [abreisetagOffen, setAbreisetagOffen] = useState(false);

  const [highlightedItemId, setHighlightedItemId] = useState<string | null>(null);

  // Sidebar-Suchtreffer: Kategorie wechseln, scrollen, kurz hervorheben
  useEffect(() => {
    if (!focusItemId) return;
    const target = items.find((i) => i.id === focusItemId);
    if (!target) {
      onFocusItemHandled?.();
      return;
    }
    const mainCat = target.hauptkategorie ?? 'Sonstiges';
    setActiveMainCategory(mainCat);
    setHighlightedItemId(focusItemId);

    let cancelled = false;
    const scrollTimer = window.setTimeout(() => {
      if (cancelled) return;
      const el = document.querySelector<HTMLElement>(
        `[data-packing-item-id="${CSS.escape(focusItemId)}"]`
      );
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 120);

    const clearTimer = window.setTimeout(() => {
      if (cancelled) return;
      setHighlightedItemId((current) => (current === focusItemId ? null : current));
      onFocusItemHandled?.();
    }, 2200);

    return () => {
      cancelled = true;
      window.clearTimeout(scrollTimer);
      window.clearTimeout(clearTimer);
    };
    // items bewusst nicht als Dependency: sonst bricht Sync den Highlight-Timer ab
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei neuem focusItemId
  }, [focusItemId, setActiveMainCategory, onFocusItemHandled]);

  // Group items by main category and category (nur sichtbare)
  const itemsByMainCategory = useMemo(() => {
    const grouped: Record<string, Record<string, DBPackingItem[]>> = {};
    visibleItems.forEach(item => {
      const mainCat = item.hauptkategorie ?? 'Sonstiges';
      const cat = item.kategorie ?? 'Allgemein';
      if (!grouped[mainCat]) {
        grouped[mainCat] = {};
      }
      if (!grouped[mainCat][cat]) {
        grouped[mainCat][cat] = [];
      }
      grouped[mainCat][cat].push(item);
    });
    return grouped;
  }, [visibleItems]);

  const abreisetagByMainCategory = useMemo(() => {
    const grouped: Record<string, DBPackingItem[]> = {};
    for (const item of abreisetagItems) (grouped[item.hauptkategorie ?? 'Sonstiges'] ??= []).push(item);
    return grouped;
  }, [abreisetagItems]);

  // In Listenreihenfolge; auch Hauptkategorien, in denen erst am Abreisetag etwas dazukommt
  const mainCategories = useMemo(() => {
    const gezeigt = new Set([...visibleItems, ...abreisetagItems]);
    return [
      ...new Set(items.filter((i) => gezeigt.has(i)).map((i) => i.hauptkategorie ?? 'Sonstiges')),
    ];
  }, [items, visibleItems, abreisetagItems]);

  // Erste Hauptkategorie nur setzen, wenn noch keine gewählt (Parent speichert Auswahl)
  useEffect(() => {
    if (activeMainCategoryProp !== undefined) return;
    if (mainCategories.length > 0 && !internalActiveMainCategory) {
      const first = mainCategories[0];
      if (first) setInternalActiveMainCategory(first);
    }
  }, [mainCategories, internalActiveMainCategory, activeMainCategoryProp]);

  // Für Admin (canConfirmVorgemerkt): Nur verifiziert (gepackt) zählt im Fortschritt; Kind/Gast: vorgemerkt zählt mit.
  const countedAsPacked = useCallback(
    (gepackt: boolean, vorgemerkt?: boolean) =>
      canConfirmVorgemerkt ? gepackt : gepackt || !!vorgemerkt,
    [canConfirmVorgemerkt]
  );
  // Fortschritt: Im Packprofil einer Person nur Einträge, die der Person zugeordnet sind; im Alle-Profil alle sichtbaren.
  const packstand = useMemo(
    () =>
      zaehlePackstand(visibleItems, selectedProfile, {
        nurBestaetigt: !!canConfirmVorgemerkt,
        multiGroupActive,
        alleScopeIds,
      }),
    [visibleItems, selectedProfile, canConfirmVorgemerkt, alleScopeIds, multiGroupActive]
  );

  // IntersectionObserver: erste sichtbare Kategorie im aktiven Tab ermitteln
  useEffect(() => {
    if (!onScrollContextChange || !activeMainCategory) return;
    const cats = Object.keys(itemsByMainCategory[activeMainCategory] ?? {});
    if (cats.length === 0) {
      onScrollContextChange({ mainCategory: activeMainCategory, category: '' });
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        const intersecting = entries.filter(e => e.isIntersecting).map(e => e.target as HTMLElement).filter(el => el.dataset.category);
        if (intersecting.length === 0) return;
        const topmost = intersecting.reduce((a, b) => 
          a.getBoundingClientRect().top < b.getBoundingClientRect().top ? a : b
        );
        const cat = topmost.dataset.category;
        if (cat) setFirstVisibleCategory(cat);
      },
      { root: null, rootMargin: '-20px 0px -60% 0px', threshold: 0 }
    );
    const order = cats;
    for (const c of order) {
      const el = categoryRefsMap.current.get(`${activeMainCategory}::${c}`);
      if (el) obs.observe(el);
    }
    return () => obs.disconnect();
  }, [activeMainCategory, itemsByMainCategory, onScrollContextChange]);

  // Scroll-Kontext an Parent melden
  useEffect(() => {
    if (!onScrollContextChange) return;
    const cat = firstVisibleCategory || (activeMainCategory ? Object.keys(itemsByMainCategory[activeMainCategory] ?? {})[0] : '') || '';
    onScrollContextChange(activeMainCategory ? { mainCategory: activeMainCategory, category: cat } : null);
  }, [activeMainCategory, firstVisibleCategory, itemsByMainCategory, onScrollContextChange]);

  // Handle mark all or unmark all for an item (nur für die ausgewählten Mitreisenden)
  const handleMarkAllForItem = (item: DBPackingItem, selectedTravelerIds: string[]) => {
    if (selectedTravelerIds.length === 0) return;

    let mitreisendeToProcess = item.mitreisende || [];
    if (mitreisendeToProcess.length === 0 && item.mitreisenden_typ === 'alle' && effectiveScopeMitreisende.length > 0) {
      mitreisendeToProcess = effectiveScopeMitreisende.map(m => ({
        mitreisender_id: m.id,
        mitreisender_name: m.name,
        gepackt: false
      }));
    }

    const allPacked = mitreisendeToProcess.every(m => m.gepackt);

    const updates: Array<{ mitreisenderId: string; newStatus: boolean }> = [];
    const travelerNames: string[] = [];

    selectedTravelerIds.forEach(id => {
      const m = mitreisendeToProcess.find(t => t.mitreisender_id === id);
      if (!m) return;
      const newStatus = !allPacked; // mark or unmark
      updates.push({ mitreisenderId: id, newStatus });
      travelerNames.push(m.mitreisender_name);
    });

    if (updates.length === 0) return;

    onToggleMultipleMitreisende(item.id, updates);

    if (hidePackedItems && travelerNames.length > 0) {
      const itemId = item.id;
      setUndoToast({
        visible: true,
        itemName: t('itemWithPersons', { item: item.was, persons: travelerNames.join(', ') }),
        action: () => {
          const undoUpdates = updates.map((u) => ({ ...u, newStatus: !u.newStatus }))
          onToggleMultipleMitreisende(itemId, undoUpdates)
        },
      });
    }
  };

  const showToast = (itemName: string, travelerName: string | undefined, undoAction: () => void) => {
    const displayName = travelerName ? t('itemWithPersons', { item: itemName, persons: travelerName }) : itemName;
    setUndoToast({
      visible: true,
      itemName: displayName,
      action: undoAction
    });
  };

  const isItemFullyPackedForView = useCallback(
    (item: DBPackingItem) =>
      isItemFullyPackedForProfile(
        item,
        selectedProfile,
        !!canConfirmVorgemerkt,
        ownGruppeId,
        multiGroupActive,
        pauschalGruppenFilter,
        alleScopeIds,
        allVacationGruppeIdsForList,
        effectiveScopeMitreisende
      ),
    [
      selectedProfile,
      canConfirmVorgemerkt,
      ownGruppeId,
      multiGroupActive,
      pauschalGruppenFilter,
      alleScopeIds,
      allVacationGruppeIdsForList,
      effectiveScopeMitreisende,
    ]
  );

  /** Gepackt-ausblenden: Ausgemustert in aktuell/zukünftig weiter anzeigen */
  const isHiddenByPackedFilter = useCallback(
    (item: DBPackingItem) => {
      if (!hidePackedItems) return false
      if (highlightAusgemustert && isAusgemustertStatus(item)) return false
      return isItemFullyPackedForView(item)
    },
    [hidePackedItems, highlightAusgemustert, isItemFullyPackedForView]
  );

  const packedFilterIds = useMemo(() => {
    const sichtbar = new Set<string>();
    const ausgeblendet = new Set<string>();
    for (const item of visibleItems) (isHiddenByPackedFilter(item) ? ausgeblendet : sichtbar).add(item.id);
    return { sichtbar, ausgeblendet };
  }, [visibleItems, isHiddenByPackedFilter]);
  /** Ändert sich die Ansicht statt des Packstands, wird nichts animiert */
  const ansichtKey = [selectedProfile, pauschalGruppenFilter, hidePackedItems, listDisplayMode, searchQueryTrimmed].join('|');
  const nochEinklappend = useNachlauf(
    packedFilterIds.sichtbar,
    packedFilterIds.ausgeblendet,
    `${ansichtKey}|${activeMainCategory}`,
    ZEILE_ZU_MS
  );
  /** Zeile ist ganz weg – erst dann dürfen Überschrift, Tab und Liste folgen */
  const istWeg = useCallback(
    (item: DBPackingItem) => isHiddenByPackedFilter(item) && !nochEinklappend.has(item.id),
    [isHiddenByPackedFilter, nochEinklappend]
  );

  const sortedProfileMitreisende = useMemo(
    () => sortMitreisendeNachRolleUndName(visiblePackProfileMitreisende ?? vacationMitreisende),
    [visiblePackProfileMitreisende, vacationMitreisende]
  );

  const travelerNames = useMemo(
    () => sortedProfileMitreisende.map(m => m.name),
    [sortedProfileMitreisende]
  );

  const statusMitreisende = useMemo(() => {
    if (!canSelectOtherProfiles) {
      return sortedProfileMitreisende;
    }
    const scoped = packProfileScopeMitreisende ?? vacationMitreisende;
    const isFullVacationScope =
      scoped.length >= vacationMitreisende.length && vacationMitreisende.length > 0;
    return sortMitreisendeNachRolleUndName(isFullVacationScope ? vacationMitreisende : scoped);
  }, [
    canSelectOtherProfiles,
    sortedProfileMitreisende,
    packProfileScopeMitreisende,
    vacationMitreisende,
  ]);

  const personPackStatuses = useMemo(() => {
    const isAdmin = !!canConfirmVorgemerkt;
    return statusMitreisende.map(person => {
      const profileVisible = filterVisibleItemsForProfile(items, person.id, visibleItemsFilterOpts);
      const personItems = filterPersonAssignedItems(profileVisible, person.id);
      let packed = 0;
      let pendingConfirmation = 0;
      let open = 0;
      for (const item of personItems) {
        const m = item.mitreisende?.find(t => t.mitreisender_id === person.id);
        if (!m) continue;
        if (isAdmin) {
          if (m.gepackt) packed += 1;
          else if (m.gepackt_vorgemerkt) pendingConfirmation += 1;
          else open += 1;
        } else if (m.gepackt || m.gepackt_vorgemerkt) {
          packed += 1;
        } else {
          open += 1;
        }
      }
      const total = personItems.length;
      const allPacked = total === 0 || (open === 0 && pendingConfirmation === 0);
      return { person, allPacked, packed, pendingConfirmation, open, total };
    });
  }, [statusMitreisende, items, visibleItemsFilterOpts, canConfirmVorgemerkt]);

  const personStatusById = useMemo(
    () => new Map(personPackStatuses.map((s) => [s.person.id, s])),
    [personPackStatuses]
  );

  const renderTeamOverviewRow = (
    person: Mitreisender,
    index: number,
    opts: { isCurrent: boolean; subdued: boolean }
  ) => {
    const status = personStatusById.get(person.id);
    if (!status) return null;
    const { allPacked, packed, pendingConfirmation, total } = status;
    const preset = person.farbe ? USER_COLORS.find((c) => c.bg === person.farbe) : null;
    const avatarStyle = person.farbe
      ? { backgroundColor: person.farbe, color: preset?.fg ?? '#ffffff' }
      : {
          backgroundColor: USER_COLORS[index % USER_COLORS.length]!.bg,
          color: USER_COLORS[index % USER_COLORS.length]!.fg,
        };
    const rowContent = (
      <>
        <div
          className={cn(
            'w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0',
            opts.subdued && 'opacity-80'
          )}
          style={avatarStyle}
        >
          {getInitials(person.name, travelerNames)}
        </div>
        <div className="flex-1 min-w-0 text-left">
          <div className="font-medium text-foreground truncate">
            {person.name}
            {opts.isCurrent && (
              <span className="text-xs font-normal text-muted-foreground ml-1">{t('active')}</span>
            )}
          </div>
          <div
            className={cn(
              'text-xs flex items-center gap-1 mt-0.5',
              allPacked ? 'text-brand-heading' : 'text-[#e67e22]'
            )}
          >
            {allPacked ? (
              <>
                <CheckCheck className="h-3.5 w-3.5 flex-shrink-0" />
                {t('allPacked')}
              </>
            ) : (
              <>
                <Clock className="h-3.5 w-3.5 flex-shrink-0" />
                <span>
                  {total > 0 ? t('progress', { packed, total }) : t('stillOpen')}
                  {pendingConfirmation > 0 && (
                    <>
                      {total > 0 ? ' · ' : ''}
                      {t('toCheck', { count: pendingConfirmation })}
                    </>
                  )}
                </span>
              </>
            )}
          </div>
        </div>
        {!allPacked && onProfileChange && (
          <ChevronRight className="h-5 w-5 text-gray-400 flex-shrink-0" />
        )}
      </>
    );
    if (!allPacked && onProfileChange) {
      return (
        <li key={person.id}>
          <button
            type="button"
            onClick={() => onProfileChange(person.id)}
            className={cn(
              'w-full flex items-center gap-3 p-3 rounded-xl border-2 border-subtle hover:border-primary/40 hover:bg-primary/5 transition-colors',
              opts.subdued && 'opacity-90'
            )}
          >
            {rowContent}
          </button>
        </li>
      );
    }
    return (
      <li
        key={person.id}
        className={cn(
          'flex items-center gap-3 p-3 rounded-xl border-2 border-subtle bg-muted/20',
          opts.subdued && 'opacity-90'
        )}
      >
        {rowContent}
      </li>
    );
  };

  const allPersonsFullyPacked = personPackStatuses.every(s => s.allPacked);

  // Fortschritt „alle sichtbaren Einträge“ (jeder sichtbare Eintrag zählt 1) – für Packprofil einer Person inkl. Pauschal
  const progressForAllVisible = useMemo(() => ({
    total: visibleItems.length,
    packed: visibleItems.filter(item => isItemFullyPackedForView(item)).length
  }), [visibleItems, isItemFullyPackedForView]);

  // Fortschritt „nur eigene Einträge“ (nur der Person zugeordnet, ohne Pauschal) – für Packprofil einer Person. Kind: vorgemerkt zählt; Admin: nur verifiziert.
  const progressForOwnOnly = useMemo(() => {
    const ownItems = visibleItems.filter(item =>
      item.mitreisenden_typ !== 'pauschal' && item.mitreisende?.some(m => m.mitreisender_id === selectedProfile)
    );
    const packed = ownItems.filter(item => {
      const m = item.mitreisende?.find(t => t.mitreisender_id === selectedProfile);
      return m ? countedAsPacked(m.gepackt, m.gepackt_vorgemerkt) : false;
    }).length;
    return { total: ownItems.length, packed };
  }, [visibleItems, selectedProfile, countedAsPacked]);

  // Anzeige Fortschrittsbalken: Packprofil „Alle“ = alle sichtbaren; Packprofil Person mit Pauschal-Berechtigung = umschaltbar (alle / nur eigene); sonst nur eigene.
  const displayProgress = !selectedProfile
    ? { packed: packstand.gepackt, total: packstand.gesamt }
    : canEditPauschalEntries
      ? (progressBarMode === 'all' ? progressForAllVisible : progressForOwnOnly)
      : progressForOwnOnly;
  const displayProgressPercentage = displayProgress.total > 0 ? Math.round((displayProgress.packed / displayProgress.total) * 100) : 0;

  const sortedPackProfileMitreisende = useMemo(
    () =>
      sortMitreisendeNachRolleUndName(
        visiblePackProfileMitreisende ?? vacationMitreisende
      ),
    [visiblePackProfileMitreisende, vacationMitreisende]
  )

  const activeProfileColor = useMemo(() => {
    if (!selectedProfile) return null
    const index = sortedPackProfileMitreisende.findIndex(
      (m) => m.id === selectedProfile
    )
    const person =
      index >= 0 ? sortedPackProfileMitreisende[index] : undefined
    if (person) {
      return getMitreisenderBackgroundColor(person, index >= 0 ? index : 0)
    }
    if (selectedProfileColor) {
      return getMitreisenderBackgroundColor({ farbe: selectedProfileColor }, 0)
    }
    return null
  }, [
    selectedProfile,
    sortedPackProfileMitreisende,
    selectedProfileColor,
  ])

  /** Markengrün standardmäßig; Personenfarbe nur im Modus „nur eigene Einträge“ (Klick auf Balken). */
  const progressBarColor =
    selectedProfile &&
    canEditPauschalEntries &&
    progressBarMode === 'own'
      ? (activeProfileColor ?? DEFAULT_USER_COLOR_BG)
      : BRAND_GREEN_RGB

  const isProgressBarClickable = !!(selectedProfile && canEditPauschalEntries);

  const hasItems = profileVisibleItems.length > 0;
  const allPackedFromCurrentView =
    !searchActive &&
    hasItems &&
    profileVisibleItems.every((item) => istWeg(item));
  const showTeamPackOverview = allPackedFromCurrentView && hidePackedItems && canSelectOtherProfiles && !allPersonsFullyPacked;
  const showAllPackedCelebration = allPackedFromCurrentView && hidePackedItems && (!canSelectOtherProfiles || allPersonsFullyPacked);
  const hasDisplayableSearchHits =
    visibleItems.length > 0 &&
    (!hidePackedItems || visibleItems.some((item) => !istWeg(item)));
  const showNoSearchResults = searchActive && !hasDisplayableSearchHits;
  const currentProfileName = selectedProfile
    ? vacationMitreisende.find(m => m.id === selectedProfile)?.name
    : null;
  const visibleMainCategories = useMemo(() => {
    if (!hidePackedItems) return mainCategories;
    return mainCategories.filter(mainCat => {
      if (abreisetagByMainCategory[mainCat]) return true;
      const cats = itemsByMainCategory[mainCat] ?? {};
      const allItems = Object.values(cats).flat();
      return allItems.some(item => !istWeg(item));
    });
  }, [mainCategories, itemsByMainCategory, abreisetagByMainCategory, hidePackedItems, istWeg]);

  /** Offene Einträge je Hauptkategorie – folgt Profil, Filtern und Suche wie die Liste */
  const offenByMainCategory = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(itemsByMainCategory).map(([mainCat, cats]) => [
          mainCat,
          Object.values(cats).flat().filter((item) => !isItemFullyPackedForView(item)).length,
        ])
      ),
    [itemsByMainCategory, isItemFullyPackedForView]
  );

  // Aktive Tab nur korrigieren wenn die aktuelle Hauptkategorie wirklich nicht mehr sichtbar ist
  const visibleMainCategoriesKey = visibleMainCategories.join('\u0001');
  const lastTabCorrectionKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (visibleMainCategories.length === 0) return;
    if (
      activeMainCategory &&
      visibleMainCategories.includes(activeMainCategory)
    ) {
      lastTabCorrectionKeyRef.current = null;
      return;
    }
    // Möglichst kein Tab, in dem nur der Hinweis auf den Abreisetag steht
    const preferredFirst =
      visibleMainCategories.find((cat) =>
        Object.values(itemsByMainCategory[cat] ?? {}).flat().some((item) => !istWeg(item))
      ) ?? visibleMainCategories[0]!
    const next = preferredFirst;
    const correctionKey = `${visibleMainCategoriesKey}\u0001${next}\u0001${activeMainCategory ?? ''}`;
    if (lastTabCorrectionKeyRef.current === correctionKey) return;
    lastTabCorrectionKeyRef.current = correctionKey;
    setActiveMainCategory(next);
  }, [
    visibleMainCategoriesKey,
    activeMainCategory,
    visibleMainCategories,
    itemsByMainCategory,
    istWeg,
    setActiveMainCategory,
  ]);

  // Kategorien anzeigen: wenn hidePackedItems, nur wenn mind. ein Eintrag noch sichtbar
  const shouldShowCategory = (categoryItems: DBPackingItem[]) => {
    if (!hidePackedItems) return true;
    return categoryItems.some(item => !istWeg(item));
  };

  const tabsForSwipe = (allPackedFromCurrentView && hidePackedItems)
    ? []
    : (hidePackedItems ? visibleMainCategories : mainCategories);

  /** Der neue Inhalt kommt aus der Richtung, in der der Tab liegt – beim Tippen wie beim Wischen */
  const waehleTab = (mainCat: string) => {
    const von = tabsForSwipe.indexOf(activeMainCategory);
    const nach = tabsForSwipe.indexOf(mainCat);
    if (von >= 0 && nach >= 0 && von !== nach) starteWechsel(activeMainCategory, mainCat, nach > von ? 1 : -1);
    setActiveMainCategory(mainCat);
  };

  const handleTabSwipe = (direction: 'left' | 'right') => {
    const idx = tabsForSwipe.indexOf(activeMainCategory);
    if (idx < 0) return;
    const ziel = tabsForSwipe[idx + (direction === 'left' ? 1 : -1)];
    if (ziel) waehleTab(ziel);
  };

  // Oranger Strich unter dem aktiven Tab: gleitet mit, auch wenn sich Zahlen und Breiten ändern
  const tabListeRef = useRef<HTMLDivElement | null>(null);
  const [strichX, setStrichX] = useState<number | null>(null);
  const tabsKey = tabsForSwipe.join('\u0001');
  useLayoutEffect(() => {
    const liste = tabListeRef.current;
    if (!liste) return;
    const messe = () => {
      const aktiv = liste.querySelector<HTMLElement>('[data-state="active"]');
      setStrichX(aktiv ? aktiv.offsetLeft + aktiv.offsetWidth / 2 - 25 : null);
    };
    messe();
    const beobachter = new ResizeObserver(messe);
    beobachter.observe(liste);
    return () => beobachter.disconnect();
  }, [activeMainCategory, tabsKey]);

  // Tab-Leiste zum aktiven Tab scrollen (nur den Tab-Container, nicht die ganze Seite)
  useEffect(() => {
    let rafId: number | null = null;
    if (tabsForSwipe.length > 0) {
      const scrollEl = tabsScrollContainerRef.current;
      const activeTrigger = scrollEl?.querySelector<HTMLElement>('[data-state="active"]');
      if (scrollEl && activeTrigger) {
        rafId = requestAnimationFrame(() => {
          const container = scrollEl;
          const trigger = activeTrigger;
          const triggerLeft = trigger.offsetLeft;
          const triggerWidth = trigger.offsetWidth;
          const containerWidth = container.clientWidth;
          const maxScroll = container.scrollWidth - containerWidth;
          // Tab sichtbar machen: Trigger möglichst zentriert, ohne die Seite zu scrollen
          const targetScroll = Math.max(0, Math.min(maxScroll, triggerLeft - containerWidth / 2 + triggerWidth / 2));
          container.scrollTo({ left: targetScroll, behavior: 'smooth' });
        });
      }
    }
    return () => {
      if (rafId != null) cancelAnimationFrame(rafId);
    };
  }, [activeMainCategory, tabsForSwipe.length]);

  return (
    <Tabs value={activeMainCategory} onValueChange={waehleTab} className="flex flex-col flex-1 min-h-0 min-w-0 w-full max-w-full">
      {/* Sticky-Bereich: Progress + Tabs – scrollt nie. Schatten liegt nun sicher über dem Inhalt. */}
      {/* Die Tab-Leiste ragt unter lg über den Rand – ohne clip ließe sich die ganze Seite seitlich verschieben */}
      <div className="flex-shrink-0 bg-card shadow relative z-10 overflow-x-clip">
        <div className="px-4 lg:px-8 bg-card">
          {/* Progress Bar */}
          {displayProgress.total > 0 && (
            <div className={cn("space-y-2 bg-card px-1 lg:px-0", RAHMEN_BREITE)}>
              <div className="flex items-center gap-2">
                <div
                  role={isProgressBarClickable ? 'button' : undefined}
                  tabIndex={isProgressBarClickable ? 0 : undefined}
                  onClick={isProgressBarClickable ? () => setProgressBarMode(m => m === 'all' ? 'own' : 'all') : undefined}
                  onKeyDown={isProgressBarClickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setProgressBarMode(m => m === 'all' ? 'own' : 'all'); } } : undefined}
                  className={cn(
                    "flex-1 min-w-0 h-2.5 bg-muted rounded-full overflow-hidden",
                    isProgressBarClickable && "cursor-pointer focus:outline-none focus:ring-0 focus:ring-offset-0 rounded-full"
                  )}
                  title={isProgressBarClickable ? t(`progressToggleTitle.${progressBarMode === 'all' ? 'all' : 'own'}`) : undefined}
                  aria-label={isProgressBarClickable ? t(`progressToggleLabel.${progressBarMode === 'all' ? 'all' : 'own'}`) : undefined}
                >
                  <div
                    className="h-full transition-[width] duration-[250ms] ease-out motion-reduce:transition-none"
                    style={{
                      width: `${displayProgressPercentage}%`,
                      backgroundColor: progressBarColor,
                    }}
                  />
                </div>
                <span className="text-xs font-medium text-muted-foreground flex-shrink-0">
                  {displayProgressPercentage}%
                </span>
              </div>
            </div>
          )}
        </div>
        <div
          ref={tabsScrollContainerRef}
          className={cn(
            "tabs-scrollbar-auto bg-card overflow-x-auto overflow-y-hidden -mx-4 sm:-mx-6 pl-4 pr-4 sm:pl-6 sm:pr-6 pb-2 lg:mx-0 lg:pl-2 lg:pr-8",
            tabsScrollbarVisible && "tabs-scrollbar-visible"
          )}
          style={{ WebkitOverflowScrolling: 'touch' }}
          onScroll={() => {
            setTabsScrollbarVisible(true);
            if (tabsScrollTimeoutRef.current) clearTimeout(tabsScrollTimeoutRef.current);
            tabsScrollTimeoutRef.current = setTimeout(() => {
              setTabsScrollbarVisible(false);
              tabsScrollTimeoutRef.current = null;
            }, 800);
          }}
        >
          <TabsList ref={tabListeRef} className="relative inline-flex w-max justify-start bg-transparent p-0 h-auto rounded-none">
            {tabsForSwipe.map(mainCat => (
              <TabsTrigger
                key={mainCat}
                value={mainCat}
                id={tabIdFor('trigger', mainCat)}
                aria-controls={tabIdFor('content', mainCat)}
                className="flex-shrink-0 uppercase text-xs font-semibold tracking-wide px-3.5 py-3 md:px-6 rounded-none border-b-4 border-transparent data-[state=active]:text-brand-heading data-[state=inactive]:text-[rgb(168,162,158)] dark:data-[state=inactive]:text-muted-foreground hover:text-gray-900 dark:hover:text-foreground transition-colors relative data-[state=active]:bg-transparent data-[state=inactive]:bg-transparent data-[state=active]:border-b-transparent data-[state=active]:shadow-none"
              >
                {mainCat}
                {itemsByMainCategory[mainCat] && (
                  <TabZaehler offen={offenByMainCategory[mainCat] ?? 0} kontext={ansichtKey} />
                )}
              </TabsTrigger>
            ))}
            {strichX !== null && (
              <span
                aria-hidden
                className="absolute bottom-1 left-0 h-1 w-[50px] rounded-full bg-[#e67e22] transition-transform duration-200 ease-out motion-reduce:transition-none"
                style={{ transform: `translateX(${strichX}px)` }}
              />
            )}
          </TabsList>
        </div>
      </div>

      {/* Scrollbarer Bereich: Inhalt oder "Alles gepackt"-Ansicht – Wischgeste wechselt Tab */}
      <div
        ref={setScrollBereich}
        className="flex-1 min-h-0 overflow-y-auto overflow-x-clip bg-scroll-pattern"
        onTouchStart={(e) => {
          const t = e.targetTouches[0];
          if (t) contentTouchStart.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = contentTouchStart.current;
          contentTouchStart.current = null;
          if (!start) return;
          const t = e.changedTouches[0];
          if (!t) return;
          const deltaX = start.x - t.clientX;
          const deltaY = start.y - t.clientY;
          const minSwipe = 50;
          if (Math.abs(deltaX) >= minSwipe && Math.abs(deltaX) > Math.abs(deltaY)) {
            if (deltaX > 0) handleTabSwipe('left');
            else handleTabSwipe('right');
          }
        }}
      >
        {/* Beim Blättern abgeschnitten: am Smartphone am Bildschirmrand, ab xl vor der Randspalte */}
        <div className={cn("flex min-h-full flex-col px-4 sm:px-6 lg:px-8", wechselLaeuft && "overflow-clip")}>
        <div className={cn("flex w-full flex-1 flex-col xl:grid xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-6", RAHMEN_BREITE)}>
        <div
          className={cn(
            "min-w-0 flex-1 pt-6 pb-6 lg:pb-24 select-none [webkit-touch-callout:none]",
            bulkSelectionMode && "pb-24 touch-manipulation",
            wechselLaeuft && "xl:overflow-x-clip"
          )}
        >
        {multiGroupActive &&
          unassignedPauschalItems.length > 0 &&
          canEditPauschalEntries &&
          onSetPauschalGruppen && (
          <div className="mb-4 w-full rounded-lg border border-[rgb(230,126,34)]/40 bg-[rgb(230,126,34)]/10 px-3 py-2 text-sm text-foreground">
            {onPauschalGruppenFilterChange && (
              <>
                <button
                  type="button"
                  onClick={() => onPauschalGruppenFilterChange('offen')}
                  className="font-semibold text-[rgb(230,126,34)] underline underline-offset-2 hover:no-underline"
                >
                  {t('showUnassigned')}
                </button>
                {' · '}
              </>
            )}
            {t.rich('unassignedHint', {
              count: unassignedPauschalItems.length,
              strong: (chunks) => <span className="font-semibold text-[rgb(230,126,34)]">{chunks}</span>,
            })}
          </div>
        )}
        {showTeamPackOverview ? (
          <div className="flex flex-col items-center justify-center min-h-[50vh] py-8">
            <Card className="max-w-md w-full border-primary/20 shadow-lg bg-card/95">
              <CardContent className="pt-8 pb-6 px-6 sm:px-8">
                <div className="text-center mb-6">
                  <div className="mx-auto w-14 h-14 rounded-full bg-primary/10 flex items-center justify-center mb-4">
                    <CheckCheck className="h-8 w-8 text-brand-heading" />
                  </div>
                  <h2 className="text-xl font-semibold text-brand-heading mb-2">
                    {currentProfileName
                      ? t('allPackedFor', { name: currentProfileName })
                      : t('allPackedTitle')}
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    {t('othersOpen')}
                  </p>
                </div>
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-3 px-1">
                  {t('mitreisende')}
                </p>
                {profileGroups.otherGroups.length > 0 ? (
                  <PackProfileGroupOverviewList
                    ownGroup={profileGroups.ownGroup.filter((p) =>
                      personStatusById.has(p.id)
                    )}
                    otherGroups={profileGroups.otherGroups
                      .map((g) => ({
                        ...g,
                        members: g.members.filter((p) => personStatusById.has(p.id)),
                      }))
                      .filter((g) => g.members.length > 0)}
                    selectedProfile={selectedProfile}
                    onProfileSelect={onProfileChange}
                    renderRow={(person, index, opts) =>
                      renderTeamOverviewRow(person, index, opts)
                    }
                  />
                ) : (
                  <ul className="space-y-2">
                    {personPackStatuses.map(({ person }, index) =>
                      renderTeamOverviewRow(person, index, {
                        isCurrent: selectedProfile === person.id,
                        subdued: false,
                      })
                    )}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        ) : showAllPackedCelebration ? (
          <BrandEmptyState
            className="min-h-[50vh]"
            illustration={
              <SuccessEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
            }
            title={t('allPackedTitle')}
            description={
              <>
                {canSelectOtherProfiles
                  ? t('allTravelersDone')
                  : t('allDoneOwnView')}
                <span className="mt-3 block text-lg font-medium text-brand-heading">
                  {t('haveFun')}
                </span>
              </>
            }
          />
        ) : showNoSearchResults ? (
          <BrandEmptyState
            className="min-h-[50vh]"
            illustration={
              <PacklistSearchEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
            }
            title={t('noMatches')}
            description={
              <>
                {t('noMatchesText', { query: searchQueryTrimmed })}
                <span className="mt-1 block text-xs sm:text-sm">
                  {t('noMatchesHint')}
                </span>
              </>
            }
          >
            {/* Mobil / zugeklappte Sidebar: Suche hier anpassen oder schließen */}
            {onSearchQueryChange && (
              <div className="w-full space-y-3 xl:hidden">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchQuery}
                    onChange={(e) => onSearchQueryChange(e.target.value)}
                    placeholder={tc('searchItem')}
                    className="h-10 bg-card pl-8 pr-8 text-left"
                    autoComplete="off"
                    aria-label={t('searchChange')}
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
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => onSearchQueryChange('')}
                >
                  {t('searchClose')}
                </Button>
              </div>
            )}
            <p className="hidden text-xs text-muted-foreground xl:block">
              {t('searchSidebarHint')}
            </p>
          </BrandEmptyState>
        ) : (
        <div className="relative">
        {tabsForSwipe.map(mainCat => {
          const wechselProps = listenProps(mainCat);
          return (
            <TabsContent
              key={mainCat}
              {...wechselProps}
              value={mainCat}
              id={tabIdFor('content', mainCat)}
              aria-labelledby={tabIdFor('trigger', mainCat)}
              className={cn("space-y-6 m-0", wechselProps?.className)}
            >
              {Object.entries(itemsByMainCategory[mainCat] ?? {}).map(([category, categoryItems]) => {
                if (!shouldShowCategory(categoryItems)) return null;
                
                return (
                  <div
                    key={category}
                    ref={(el) => {
                      categoryRefsMap.current.set(`${mainCat}::${category}`, el);
                    }}
                    data-category={category}
                    data-main-category={mainCat}
                  >
                    {/* Category Subheading */}
                    <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-wider mb-3 px-1">
                      {category}
                    </h3>
                    
                    {/* Items in this category - transparenter Hintergrund für beige Sichtbarkeit */}
                    <Card className="border-none shadow-none overflow-hidden bg-transparent">
                      <CardContent className="p-0 bg-transparent">
                        {categoryItems.map(item => (
                            <PackingItem
                              key={item.id}
                              id={item.id}
                              was={item.was}
                              anzahl={item.anzahl}
                              isTemporaer={item.is_temporaer}
                              gepackt={item.gepackt}
                              gepackt_vorgemerkt={item.gepackt_vorgemerkt}
                              bemerkung={item.bemerkung}
                              transport_name={item.transport_name}
                              mitreisenden_typ={item.mitreisenden_typ}
                              mitreisende={item.mitreisende}
                              onToggle={onToggle}
                              onSetPacked={onSetPacked}
                              onSetMitreisenderPacked={onSetMitreisenderPacked}
                              onToggleMitreisender={onToggleMitreisender}
                              onEdit={onEdit}
                              onDelete={onDelete}
                              onReplaceWithSuccessor={onReplaceWithSuccessor}
                              successorAlreadyOnList={
                                !!item.ersetzt_durch_id && packedGegenstandIds.has(item.ersetzt_durch_id)
                              }
                              onConfirmVorgemerkt={onConfirmVorgemerkt}
                              onRemoveVorgemerkt={onRemoveVorgemerkt}
                              canConfirmVorgemerkt={canConfirmVorgemerkt}
                              details={item.details}
                              fullItem={item}
                              fremdGeaendert={fremdeAenderungen?.get(item.id)}
                              selectedProfile={selectedProfile}
                              hidePackedItems={hidePackedItems}
                              vacationMitreisende={effectiveScopeMitreisende}
                              ownGroupMitreisende={ownGroupMitreisende}
                              transportVehicles={transportVehicles}
                              personFarben={personFarben}
                              onMarkAllConfirm={(ids) => handleMarkAllForItem(item, ids)}
                              onShowToast={showToast}
                              canEditPauschalEntries={canEditPauschalEntries}
                              multiGroupActive={multiGroupActive}
                              ownGruppeId={ownGruppeId}
                              isAdmin={isAdmin}
                              gruppenMap={gruppenMap}
                              vacationGroups={profileGroups}
                              onOpenAssignment={
                                canEditPauschalEntries && !bulkSelectionMode
                                  ? (item) => setAssignmentItemId(item.id)
                                  : undefined
                              }
                              onToggleGruppe={onToggleGruppe}
                              onSetGruppePacked={onSetGruppePacked}
                              pauschalGruppenFilter={pauschalGruppenFilter}
                              bulkSelectionMode={bulkSelectionMode}
                              bulkSelected={bulkSelectedIds.has(item.id)}
                              bulkSelectable={showBulkSelectionUi}
                              onBulkSelectionToggle={
                                showBulkSelectionUi ? () => toggleBulkSelection(item.id) : undefined
                              }
                              onBulkSelectionStart={
                                showBulkSelectionUi ? () => startBulkSelection(item.id) : undefined
                              }
                              packListTabKey={`${mainCat}|${selectedProfile ?? 'alle'}|${pauschalGruppenFilter}`}
                              searchFocusHighlight={highlightedItemId === item.id}
                              highlightAusgemustert={highlightAusgemustert}
                            />
                          ))}
                      </CardContent>
                    </Card>
                  </div>
                );
              })}
              {abreisetagByMainCategory[mainCat] && (
                <AbreisetagHinweis
                  items={abreisetagByMainCategory[mainCat]}
                  selectedProfile={selectedProfile}
                  mitreisende={effectiveScopeMitreisende}
                  transportVehicles={transportVehicles}
                  offen={abreisetagOffen}
                  onOffenChange={setAbreisetagOffen}
                />
              )}
            </TabsContent>
          );
        })}
        </div>
        )}
        </div>
        {randspalte && (
          <div className="hidden py-6 xl:block">
            <div ref={setRandspalteEl} className="sticky" style={{ top: randspalteTop }}>
              {randspalte}
            </div>
          </div>
        )}
        </div>
        </div>
      </div>
      {undoToast && (
        /* Am PC an der rechten Kante der Liste: Rahmenrand + Randspalte 320 + Abstand 24 */
        <UndoToast
          isVisible={undoToast.visible}
          itemName={undoToast.itemName}
          message={undoToast.message}
          onUndo={undoToast.action}
          onDismiss={() => setUndoToast(null)}
          className="xl:right-[calc(max(2rem,100%-1592px)+344px)]"
        />
      )}
      {assignmentItem && onSetPauschalGruppen && (
        <PauschalGruppeAssignmentModal
          open={!!assignmentItem}
          onOpenChange={(o) => !o && setAssignmentItemId(null)}
          itemName={assignmentItem.was}
          vacationGroups={vacationGroupsForSheet}
          currentModus={assignmentItem.pauschal_gruppen_modus}
          currentVerantwortlicheGruppeId={assignmentItem.verantwortliche_gruppe_id}
          currentGruppeIds={(assignmentItem.gruppen ?? []).map((g) => g.gruppe_id)}
          ownGruppeId={ownGruppeId}
          onAssign={(payload) => {
            onSetPauschalGruppen(assignmentItem.id, payload);
          }}
        />
      )}
      {onBulkSetPauschalGruppen && (
        <PauschalGruppeAssignmentModal
          open={bulkAssignOpen}
          onOpenChange={setBulkAssignOpen}
          itemName=""
          itemCount={bulkSelectedIds.size}
          vacationGroups={vacationGroupsForSheet}
          ownGruppeId={ownGruppeId}
          deferApply
          onConfirm={(payload) => {
            const ids = [...bulkSelectedIds];
            const previous = new Map(
              ids.map((id) => {
                const item = items.find((i) => i.id === id);
                return [id, item ? snapshotPauschalGruppenAssignment(item) : null] as const;
              })
            );
            onBulkSetPauschalGruppen(ids, payload);
            setBulkAssignOpen(false);
            exitBulkSelection();
            setUndoToast({
              visible: true,
              itemName: '',
              message: t('assignedCount', { count: ids.length }),
              action: () => {
                const undoEntries = [...previous.entries()].filter(
                  (entry): entry is [string, PauschalGruppenAssignmentPayload] => entry[1] != null
                );
                for (const [id, prevPayload] of undoEntries) {
                  onSetPauschalGruppen?.(id, prevPayload);
                }
              },
            });
          }}
        />
      )}
      {bulkSelectionMode && showBulkSelectionUi && (
        <BulkSelectionBar
          count={bulkSelectedIds.size}
          onCancel={exitBulkSelection}
          onAssign={
            showBulkAssignUi && allSelectedBulkAssignable
              ? () => {
                  if (bulkSelectedIds.size === 0) return;
                  const ids = [...bulkSelectedIds];
                  const openAssign = () => setBulkAssignOpen(true);
                  if (beforeBulkAssign) beforeBulkAssign(ids, openAssign);
                  else openAssign();
                }
              : undefined
          }
          onEdit={
            onBulkUpdatePackingItems
              ? () => {
                  if (bulkSelectedIds.size > 0) startBulkEditFlow();
                }
              : undefined
          }
          onDelete={
            onBulkDeletePackingItems
              ? () => {
                  if (bulkSelectedIds.size > 0) startBulkDeleteFlow();
                }
              : undefined
          }
        />
      )}
      {bulkPersonsDialog && (
        <MarkAllConfirmationDialog
          isOpen
          onClose={() => setBulkPersonsDialog(null)}
          onConfirm={handleBulkPersonsConfirm}
          itemName={
            bulkPersonsDialog.mode === 'delete' && bulkSelectedItems.length > 0
              ? bulkSelectedItems.length === 1
                ? bulkSelectedItems[0]!.was
                : t('entriesCount', { count: bulkSelectedItems.length })
              : ''
          }
          travelers={bulkPersonsDialog.travelers}
          deleteMode={bulkPersonsDialog.mode === 'delete'}
          editMode={bulkPersonsDialog.mode === 'edit'}
        />
      )}
      {onBulkUpdatePackingItems && (
        <BulkPackingEditModal
          open={bulkEditOpen}
          onOpenChange={setBulkEditOpen}
          itemCount={bulkSelectedIds.size}
          transportVehicles={transportVehicles}
          fieldDefaults={bulkEditFieldDefaults}
          bemerkungMode={bulkEditBemerkungMode}
          onConfirm={async (patch) => {
            const ids = [...bulkSelectedIds];
            const ok = await onBulkUpdatePackingItems(
              ids,
              patch,
              bulkSelectedPersonIds ?? undefined
            );
            if (ok) {
              setBulkEditOpen(false);
              exitBulkSelection();
            }
          }}
        />
      )}
      {onBulkDeletePackingItems && (
        <BulkPackingDeleteDialog
          open={bulkDeleteOpen}
          onOpenChange={setBulkDeleteOpen}
          itemNames={bulkSelectedItems.map((i) => i.was)}
          semantics={bulkDeleteSemantics}
          isLoading={bulkDeleteLoading}
          onConfirm={async () => {
            const ids = [...bulkSelectedIds];
            setBulkDeleteLoading(true);
            try {
              const result = await onBulkDeletePackingItems(
                ids,
                bulkSelectedPersonIds ?? undefined
              );
              const ok = result === true || (typeof result === 'object' && result.ok);
              if (ok) {
                if (typeof result === 'object' && result.undo) {
                  setUndoToast({
                    visible: true,
                    itemName: '',
                    message: result.undo.message,
                    action: result.undo.action,
                  });
                }
                exitBulkSelection();
              }
            } finally {
              setBulkDeleteLoading(false);
            }
          }}
        />
      )}
    </Tabs>
  );
}
