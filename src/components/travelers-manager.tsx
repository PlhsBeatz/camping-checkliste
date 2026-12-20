import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState, useEffect, useMemo } from 'react'
import { useTranslations } from 'next-intl'
import { ResponsiveModal } from '@/components/ui/responsive-modal'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { WeightInput } from '@/components/ui/weight-input'
import { Checkbox } from '@/components/ui/checkbox'
import { parseWeightInput } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Trash2, Star, MoreVertical, Pencil, Mail, Copy, KeyRound, Share2, AlertTriangle } from 'lucide-react'
import { BrandEmptyState } from '@/components/brand-empty-state'
import {
  EMPTY_ILLUSTRATION_CLASS,
  PeopleEmptyIllustration,
} from '@/components/brand-empty-illustrations'
import { Mitreisender, MitreisendenGruppe, Personentyp } from '@/lib/db/types'
import { DEFAULT_INVITE_ROLE, INVITABLE_ROLES, isMemberRole, type InvitableRole, type UserRole } from '@/lib/user-roles'
import { assignableRoles, canManageUserWithRole } from '@/lib/faehigkeiten'
import { userRoleLabel, personentypLabel } from '@/lib/user-role-labels'
import { useAuth } from '@/components/auth-provider'
import type { ApiResponse } from '@/lib/api-types'
import {
  KIND_BERECHTIGUNG_OPTIONS,
  ERWACHSEN_BERECHTIGUNG_OPTIONS,
  filterErwachsenBerechtigungen,
  isWartungOptimierungBerechtigung,
  toggleBerechtigung,
} from '@/lib/berechtigungen'
import {
  USER_COLORS,
  DEFAULT_USER_COLOR_BG,
  getMitreisenderAvatarStyle,
} from '@/lib/user-colors'
import { getInitials } from '@/lib/utils'
import { sortMitreisendeNachRolleUndName } from '@/lib/mitreisenden-sort'
import { compareText } from '@/lib/i18n/format'

function emptyTravelerForm(gruppeId: string) {
  return {
    name: '',
    gruppeId,
    personentyp: 'erwachsen' as Personentyp,
    farbe: DEFAULT_USER_COLOR_BG,
    koerpergewicht: '',
  }
}

function TravelerRow({
  traveler,
  initials,
  index,
  onEdit,
  onDelete,
  onInvite,
  onResetPassword,
  canDelete,
  resettingUserId,
}: {
  traveler: Mitreisender
  initials: string
  index: number
  onEdit: (t: Mitreisender) => void
  onDelete: (id: string) => void
  onInvite: (t: Mitreisender) => void
  onResetPassword?: (t: Mitreisender) => void
  /** Löschen anbieten – bei verknüpftem Konto nur, wenn man dessen Zugang entziehen darf (#405) */
  canDelete: boolean
  resettingUserId?: string | null
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const tr = useTranslations('mitreisende')
  const tc = useTranslations('common')
  return (
    <div
      className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50 bg-card"
    >
      <div className="flex items-center gap-3">
        <div
          className="h-10 w-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0"
          style={getMitreisenderAvatarStyle(traveler, index)}
        >
          {initials}
        </div>
        <div>
          <p className="font-medium">{traveler.name}</p>
          {traveler.user_id && (
            <p className="text-xs text-muted-foreground">
              {traveler.user_email ?? '–'}
              {traveler.user_role != null && ` · ${userRoleLabel(traveler.user_role)}`}
              {traveler.personentyp != null && ` · ${personentypLabel(traveler.personentyp)}`}
            </p>
          )}
        </div>
      </div>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <Button aria-label={tc('moreActions')} variant="ghost" size="sm" className="h-8 w-8 p-0">
            <MoreVertical className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {!traveler.user_id && (
            <DropdownMenuItem
              onSelect={() => {
                setMenuOpen(false)
                onInvite(traveler)
              }}
            >
              <Mail className="h-4 w-4 mr-2" />
              {tr('createInvite')}
            </DropdownMenuItem>
          )}
          {traveler.user_id && onResetPassword && (
            <DropdownMenuItem
              onSelect={() => {
                setMenuOpen(false)
                onResetPassword(traveler)
              }}
              disabled={resettingUserId === traveler.user_id}
            >
              <KeyRound className="h-4 w-4 mr-2" />
              {resettingUserId === traveler.user_id ? tr('resetting') : tr('resetPassword')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => {
              setMenuOpen(false)
              onEdit(traveler)
            }}
          >
            <Pencil className="h-4 w-4 mr-2" />
            {tc('edit')}
          </DropdownMenuItem>
          {canDelete && (
            <DropdownMenuItem
              onSelect={() => {
                setMenuOpen(false)
                onDelete(traveler.id)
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
  )
}

interface TravelersManagerProps {
  travelers: Mitreisender[]
  gruppen?: MitreisendenGruppe[]
  onRefresh: () => void
  openNewTravelerTrigger?: boolean
  onOpenNewTravelerConsumed?: () => void
  openNewGroupTrigger?: boolean
  onOpenNewGroupConsumed?: () => void
}

export function TravelersManager({
  travelers,
  gruppen = [],
  onRefresh,
  openNewTravelerTrigger,
  onOpenNewTravelerConsumed,
  openNewGroupTrigger,
  onOpenNewGroupConsumed,
}: TravelersManagerProps) {
  const { canAccessConfig, user, refetch } = useAuth()
  const tr = useTranslations('mitreisende')
  const tc = useTranslations('common')
  const [showDialog, setShowDialog] = useState(false)
  const [editingTraveler, setEditingTraveler] = useState<Mitreisender | null>(null)
  const [deleteTravelerId, setDeleteTravelerId] = useState<string | null>(null)
  const [inviteTraveler, setInviteTraveler] = useState<Mitreisender | null>(null)
  const [inviteRole, setInviteRole] = useState<InvitableRole>(DEFAULT_INVITE_ROLE)
  const [inviteLink, setInviteLink] = useState<string | null>(null)
  const [inviteBerechtigungen, setInviteBerechtigungen] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [resetResult, setResetResult] = useState<{ email: string; temporaryPassword: string } | null>(null)
  const [copyFeedback, setCopyFeedback] = useState(false)
  const [resettingUserId, setResettingUserId] = useState<string | null>(null)
  // Löschen einer Person mit Konto (#405): Zugang entziehen und/oder Person löschen
  const [zugangEntziehen, setZugangEntziehen] = useState(false)
  const [personLoeschen, setPersonLoeschen] = useState(false)

  const [resetPasswordConfirmTraveler, setResetPasswordConfirmTraveler] = useState<Mitreisender | null>(null)
  const [assignMeConfirmOpen, setAssignMeConfirmOpen] = useState(false)

  const [showGroupDialog, setShowGroupDialog] = useState(false)
  const [editingGroup, setEditingGroup] = useState<MitreisendenGruppe | null>(null)
  const [deleteGroupId, setDeleteGroupId] = useState<string | null>(null)
  const [groupForm, setGroupForm] = useState({
    name: '',
    urlaubStandardMitnehmen: false,
  })

  const [form, setForm] = useState({
    name: '',
    gruppeId: '',
    personentyp: 'erwachsen' as Personentyp,
    farbe: DEFAULT_USER_COLOR_BG,
    koerpergewicht: '',
  })
  const [formBerechtigungen, setFormBerechtigungen] = useState<string[]>([])
  const [formUserRole, setFormUserRole] = useState<UserRole | ''>('')

  const groupedTravelers = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; urlaubDefault: boolean; sortOrder: number; travelers: Mitreisender[] }
    >()
    for (const t of travelers) {
      const gid = t.gruppe_id ?? 'unknown'
      const gmeta = gruppen.find((g) => g.id === gid)
      const gname = t.gruppe_name ?? gmeta?.name ?? tr('noHousehold')
      const urlaubDefault = gmeta?.urlaub_standard_mitnehmen ?? t.urlaub_standard_mitnehmen ?? false
      const sortOrder = gmeta?.sort_order ?? 999
      if (!map.has(gid)) {
        map.set(gid, { id: gid, name: gname, urlaubDefault, sortOrder, travelers: [] })
      }
      map.get(gid)!.travelers.push(t)
    }
    for (const g of gruppen) {
      if (!map.has(g.id)) {
        map.set(g.id, {
          id: g.id,
          name: g.name,
          urlaubDefault: g.urlaub_standard_mitnehmen,
          sortOrder: g.sort_order,
          travelers: [],
        })
      }
    }
    return [...map.values()].sort(
      (a, b) => a.sortOrder - b.sortOrder || compareText(a.name, b.name)
    )
  }, [travelers, gruppen, tr])

  const sortedGruppen = useMemo(
    () =>
      gruppen.length > 0
        ? [...gruppen].sort((a, b) => a.sort_order - b.sort_order || compareText(a.name, b.name))
        : groupedTravelers.map((g) => ({
            id: g.id,
            name: g.name,
            sort_order: g.sortOrder,
            ist_standard_familie: g.urlaubDefault,
            urlaub_standard_mitnehmen: g.urlaubDefault,
            created_at: '',
          })),
    [gruppen, groupedTravelers]
  )

  const defaultGruppeId = useMemo(() => {
    const preferred = sortedGruppen.find((g) => g.urlaub_standard_mitnehmen)?.id
    // Ohne Haushalt keine Vorauswahl (#452) – kein fest verdrahteter Bestands-Haushalt
    return preferred ?? sortedGruppen[0]?.id ?? ''
  }, [sortedGruppen])

  const gruppenForSelect = useMemo(() => {
    if (!form.gruppeId || sortedGruppen.some((g) => g.id === form.gruppeId)) {
      return sortedGruppen
    }
    const meta = gruppen.find((g) => g.id === form.gruppeId)
    const travelerMeta = travelers.find((t) => t.gruppe_id === form.gruppeId)
    return [
      ...sortedGruppen,
      {
        id: form.gruppeId,
        name: meta?.name ?? travelerMeta?.gruppe_name ?? tr('household'),
        sort_order: meta?.sort_order ?? 999,
        ist_standard_familie: meta?.ist_standard_familie ?? false,
        urlaub_standard_mitnehmen: meta?.urlaub_standard_mitnehmen ?? false,
        created_at: meta?.created_at ?? '',
      },
    ].sort((a, b) => a.sort_order - b.sort_order || compareText(a.name, b.name))
  }, [sortedGruppen, form.gruppeId, gruppen, travelers, tr])

  const selectedGruppeMeta = gruppen.find((g) => g.id === form.gruppeId)
  const inStandardReisegruppe = selectedGruppeMeta?.urlaub_standard_mitnehmen ?? false
  const showNonStandardGroupPermWarning =
    !inStandardReisegruppe &&
    formBerechtigungen.some(isWartungOptimierungBerechtigung)

  const inviteGruppeMeta = inviteTraveler
    ? gruppen.find((g) => g.id === inviteTraveler.gruppe_id)
    : undefined
  const inviteInStandardReisegruppe = inviteGruppeMeta?.urlaub_standard_mitnehmen ?? false
  const showInviteNonStandardGroupPermWarning =
    !inviteInStandardReisegruppe &&
    inviteBerechtigungen.some(isWartungOptimierungBerechtigung)

  const handleCreate = async () => {
    if (!form.name.trim()) {
      alert(tr('nameRequired'))
      return
    }

    setIsLoading(true)
    try {
      const res = await fetch('/api/mitreisende', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: form.name,
          gruppeId: form.gruppeId || null,
          personentyp: form.personentyp,
          farbe: form.farbe || null,
          koerpergewicht: (() => {
            const p = parseWeightInput(form.koerpergewicht)
            return p != null && p > 0 ? p : null
          })(),
        }),
      })
      const data = (await res.json()) as ApiResponse<unknown>
      if (data.success) {
        setShowDialog(false)
        setForm(emptyTravelerForm(defaultGruppeId))
        await onRefresh()
      } else {
        alert(tc('errorWithDetail', { error: apiFehlertext(data) ?? tc('unknown') }))
      }
    } catch (error) {
      console.error('Failed to create traveler:', error)
      alert(tc('createError'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleUpdate = async () => {
    if (!editingTraveler || !form.name.trim()) {
      alert(tr('nameRequired'))
      return
    }

    setIsLoading(true)
    try {
      const res = await fetch('/api/mitreisende', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingTraveler.id,
          name: form.name,
          gruppeId: form.gruppeId || null,
          personentyp: form.personentyp,
          farbe: form.farbe || null,
          koerpergewicht: (() => {
            const p = parseWeightInput(form.koerpergewicht)
            return p != null && p > 0 ? p : null
          })(),
        }),
      })
      const data = (await res.json()) as ApiResponse<unknown>
      if (!data.success) {
        alert(tc('errorWithDetail', { error: apiFehlertext(data) ?? tc('unknown') }))
        return
      }
      if (editingTraveler.user_id && formUserRole && formUserRole !== editingTraveler.user_role) {
        const roleRes = await fetch(`/api/users/${editingTraveler.user_id}/role`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: formUserRole }),
        })
        const roleData = (await roleRes.json()) as ApiResponse<unknown>
        if (!roleData.success) {
          alert(tr('roleUpdateFailed'))
        }
      }
      if (form.personentyp === 'kind') {
        const permRes = await fetch(`/api/mitreisende/${editingTraveler.id}/berechtigungen`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ berechtigungen: formBerechtigungen }),
        })
        const permData = (await permRes.json()) as ApiResponse<unknown>
        if (!permData.success) {
          alert(tr('permissionsUpdateFailed'))
        }
      } else if (editingTraveler.user_id && formUserRole && isMemberRole(formUserRole)) {
        const permRes = await fetch(`/api/mitreisende/${editingTraveler.id}/berechtigungen`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            berechtigungen: filterErwachsenBerechtigungen(formBerechtigungen),
          }),
        })
        const permData = (await permRes.json()) as ApiResponse<unknown>
        if (!permData.success) {
          alert(tr('permissionsUpdateFailed'))
        }
      }
      setShowDialog(false)
      setEditingTraveler(null)
      setForm(emptyTravelerForm(defaultGruppeId))
      setFormBerechtigungen([])
      setFormUserRole('')
      await onRefresh()
    } catch (error) {
      console.error('Failed to update traveler:', error)
      alert(tc('updateError'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleDelete = (id: string) => {
    setZugangEntziehen(false)
    setPersonLoeschen(false)
    setDeleteTravelerId(id)
  }

  const deleteTarget = deleteTravelerId ? travelers.find((t) => t.id === deleteTravelerId) ?? null : null
  const deleteMitKonto = !!deleteTarget?.user_id

  const executeDeleteTraveler = async () => {
    if (!deleteTravelerId) return
    const id = deleteTravelerId
    const kontoId = deleteTarget?.user_id ?? null

    setIsLoading(true)
    try {
      // Erst den Zugang entziehen – eine Person mit Konto lässt sich nicht löschen
      if (kontoId && zugangEntziehen) {
        const res = await fetch(`/api/users/${encodeURIComponent(kontoId)}`, { method: 'DELETE' })
        const data = (await res.json()) as ApiResponse<unknown>
        if (!data.success) {
          alert(tc('errorWithDetail', { error: apiFehlertext(data) ?? tc('unknown') }))
          return
        }
      }
      if (!kontoId || personLoeschen) {
        const res = await fetch(`/api/mitreisende?id=${id}`, {
          method: 'DELETE'
        })
        const data = (await res.json()) as ApiResponse<unknown>
        if (!data.success) {
          alert(tc('errorWithDetail', { error: apiFehlertext(data) ?? tc('unknown') }))
        }
      }
    } catch (error) {
      console.error('Failed to delete traveler:', error)
      alert(tc('deleteError'))
    } finally {
      setIsLoading(false)
      onRefresh()
    }
  }

  const openEdit = (traveler: Mitreisender) => {
    setEditingTraveler(traveler)
    setForm({
      name: traveler.name,
      gruppeId: traveler.gruppe_id || defaultGruppeId,
      personentyp: traveler.personentyp ?? 'erwachsen',
      farbe: traveler.farbe || DEFAULT_USER_COLOR_BG,
      koerpergewicht:
        traveler.koerpergewicht != null && traveler.koerpergewicht > 0
          ? String(traveler.koerpergewicht)
          : '',
    })
    setFormUserRole(traveler.user_role || '')
    setFormBerechtigungen([])
    setShowDialog(true)
  }

  useEffect(() => {
    if (!editingTraveler) {
      setFormBerechtigungen([])
      setFormUserRole('')
      return
    }
    setFormUserRole(editingTraveler.user_role || '')
    const fetchBerechtigungen = async () => {
      try {
        const res = await fetch(`/api/mitreisende/${editingTraveler.id}/berechtigungen`)
        const data = (await res.json()) as { success?: boolean; data?: string[] }
        if (data.success && Array.isArray(data.data)) {
          setFormBerechtigungen(data.data)
        }
      } catch {
        // ignore
      }
    }
    fetchBerechtigungen()
  }, [editingTraveler])

  const openEditGroup = (group: MitreisendenGruppe) => {
    setEditingGroup(group)
    setGroupForm({
      name: group.name,
      urlaubStandardMitnehmen: group.urlaub_standard_mitnehmen,
    })
    setShowGroupDialog(true)
  }

  const handleSaveGroup = async () => {
    if (!groupForm.name.trim()) {
      alert(tr('householdNameRequired'))
      return
    }
    setIsLoading(true)
    try {
      const payload = {
        name: groupForm.name.trim(),
        urlaubStandardMitnehmen: groupForm.urlaubStandardMitnehmen,
      }
      const res = await fetch('/api/mitreisenden-gruppen', {
        method: editingGroup ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingGroup ? { id: editingGroup.id, ...payload } : payload),
      })
      const data = (await res.json()) as ApiResponse<unknown>
      if (data.success) {
        setShowGroupDialog(false)
        setEditingGroup(null)
        await onRefresh()
      } else {
        alert(tc('errorWithDetail', { error: apiFehlertext(data) ?? tc('unknown') }))
      }
    } catch {
      alert(tr('householdSaveFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  const executeDeleteGroup = async () => {
    if (!deleteGroupId) return
    setIsLoading(true)
    try {
      const res = await fetch(`/api/mitreisenden-gruppen?id=${encodeURIComponent(deleteGroupId)}`, {
        method: 'DELETE',
      })
      const data = (await res.json()) as ApiResponse<unknown>
      if (data.success) {
        setDeleteGroupId(null)
        await onRefresh()
      } else {
        alert(tc('errorWithDetail', { error: apiFehlertext(data) ?? tc('unknown') }))
      }
    } catch {
      alert(tr('householdDeleteFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  const openInvite = (traveler: Mitreisender) => {
    setInviteTraveler(traveler)
    setInviteRole(DEFAULT_INVITE_ROLE)
    setInviteLink(null)
    setInviteBerechtigungen([])
  }

  useEffect(() => {
    if (openNewTravelerTrigger) {
      setEditingTraveler(null)
      setForm(emptyTravelerForm(defaultGruppeId))
      setShowDialog(true)
      onOpenNewTravelerConsumed?.()
    }
  }, [openNewTravelerTrigger, onOpenNewTravelerConsumed, defaultGruppeId])

  useEffect(() => {
    if (openNewGroupTrigger) {
      setEditingGroup(null)
      setGroupForm({ name: '', urlaubStandardMitnehmen: false })
      setShowGroupDialog(true)
      onOpenNewGroupConsumed?.()
    }
  }, [openNewGroupTrigger, onOpenNewGroupConsumed])

  const handleAssignMe = async () => {
    if (!editingTraveler || editingTraveler.user_id || user?.mitreisender_id) return
    setIsLoading(true)
    try {
      const res = await fetch('/api/auth/assign-me', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mitreisenderId: editingTraveler.id })
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (data.success) {
        await refetch()
        onRefresh()
        setShowDialog(false)
        setEditingTraveler(null)
        setAssignMeConfirmOpen(false)
      } else {
        alert(tc('errorWithDetail', { error: apiFehlertext(data) ?? tc('unknown') }))
      }
    } catch (error) {
      console.error('Failed to assign me:', error)
      alert(tr('assignFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  const showAssignMeOption =
    !!editingTraveler &&
    !editingTraveler.user_id &&
    !user?.mitreisender_id

  const handleCreateInvite = async () => {
    if (!inviteTraveler) return
    setIsLoading(true)
    try {
      if (inviteTraveler.personentyp === 'kind' || inviteBerechtigungen.length > 0) {
        const permRes = await fetch(`/api/mitreisende/${inviteTraveler.id}/berechtigungen`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ berechtigungen: inviteBerechtigungen }),
        })
        const permData = (await permRes.json()) as { success?: boolean }
        if (!permData.success) {
          alert(tr('permissionsSaveFailed'))
          return
        }
      }
      const res = await fetch('/api/auth/invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mitreisenderId: inviteTraveler.id, role: inviteRole })
      })
      const data = (await res.json()) as { success?: boolean; link?: string; error?: string }
      if (data.success && data.link) {
        setInviteLink(data.link)
      } else {
        alert(tc('errorWithDetail', { error: apiFehlertext(data) ?? tc('unknown') }))
      }
    } catch (error) {
      console.error('Failed to create invite:', error)
      alert(tr('inviteFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  const copyInviteLink = () => {
    if (inviteLink && navigator.clipboard) {
      navigator.clipboard.writeText(inviteLink)
      alert(tr('linkCopied'))
    }
  }

  const handleResetPassword = async (traveler: Mitreisender) => {
    if (!traveler.user_id) return
    setResettingUserId(traveler.user_id)
    setResetResult(null)
    try {
      const res = await fetch('/api/auth/password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: traveler.user_id })
      })
      const data = (await res.json()) as {
        success?: boolean
        temporaryPassword?: string
        email?: string
        error?: string
      }
      if (data.success && data.temporaryPassword != null) {
        setResetResult({
          email: data.email ?? '',
          temporaryPassword: data.temporaryPassword
        })
      } else {
        alert(apiFehlertext(data) ?? tr('resetFailed'))
      }
    } catch {
      alert(tc('resetError'))
    } finally {
      setResettingUserId(null)
    }
  }

  const copyResetPassword = () => {
    if (!resetResult) return
    navigator.clipboard?.writeText(resetResult.temporaryPassword).then(() => {
      setCopyFeedback(true)
      setTimeout(() => setCopyFeedback(false), 2000)
    })
  }

  const shareResetPassword = () => {
    if (!resetResult) return
    const text = tr('shareText', {
      email: resetResult.email,
      password: resetResult.temporaryPassword,
    })
    const copyToClipboard = () => {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(text)
      }
      setCopyFeedback(true)
      setTimeout(() => setCopyFeedback(false), 2000)
    }
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      navigator.share({
        title: tr('passwordReset'),
        text
      }).catch(copyToClipboard)
    } else {
      copyToClipboard()
    }
  }

  const travelerNames = travelers.map((t) => t.name)
  const getTravelerInitials = (name: string) => getInitials(name, travelerNames)

  const getGruppeMeta = (groupId: string): MitreisendenGruppe | undefined =>
    sortedGruppen.find((g) => g.id === groupId)

  return (
    <div className="space-y-6">
      {groupedTravelers.map((group) => {
        const sorted = sortMitreisendeNachRolleUndName(group.travelers)
        const groupMeta = getGruppeMeta(group.id)
        return (
          <div key={group.id} className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 text-base font-semibold">
                  {group.urlaubDefault && (
                    <Star className="h-4 w-4" style={{ color: 'rgb(230,126,34)', fill: 'rgb(230,126,34)' }} />
                  )}
                  {group.name}
                </h3>
                {group.urlaubDefault && (
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {tr('householdDefault')}
                  </p>
                )}
              </div>
              {canAccessConfig && groupMeta && group.id !== 'unknown' && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button aria-label={tc('moreActions')} variant="ghost" size="sm" className="h-8 w-8 p-0 shrink-0">
                      <MoreVertical className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => openEditGroup(groupMeta)}>
                      <Pencil className="h-4 w-4 mr-2" />
                      {tc('edit')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => setDeleteGroupId(groupMeta.id)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      {tc('delete')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
            {sorted.length === 0 ? (
              <p className="text-sm text-muted-foreground border rounded-lg p-3">
                {tr('householdEmpty')}
              </p>
            ) : (
              <div className="space-y-2">
                {sorted.map((traveler, idx) => (
                  <TravelerRow
                    key={traveler.id}
                    traveler={traveler}
                    initials={getTravelerInitials(traveler.name)}
                    index={idx}
                    onEdit={openEdit}
                    onDelete={handleDelete}
                    onInvite={openInvite}
                    onResetPassword={canAccessConfig ? (t) => setResetPasswordConfirmTraveler(t) : undefined}
                    canDelete={
                      !traveler.user_id ||
                      (canAccessConfig &&
                        user != null &&
                        traveler.user_id !== user.id &&
                        (traveler.user_role == null || canManageUserWithRole(user, traveler.user_role)))
                    }
                    resettingUserId={resettingUserId}
                  />
                ))}
              </div>
            )}
          </div>
        )
      })}

      {travelers.length === 0 && sortedGruppen.length === 0 && (
        <BrandEmptyState
          className="min-h-[36vh] py-10"
          illustration={
            <PeopleEmptyIllustration className={EMPTY_ILLUSTRATION_CLASS} />
          }
          title={tr('emptyTitle')}
          description={tr('emptyDescription')}
        />
      )}

      {/* Create/Edit Dialog – Padding wie Packliste/Ausrüstung (px-6) */}
      <ResponsiveModal
        open={showDialog}
        onOpenChange={setShowDialog}
        title={editingTraveler ? tr('editTraveler') : tr('newTraveler')}
        contentClassName="max-w-2xl max-h-[90vh] overflow-y-auto"
        noPadding
      >
        <div className="space-y-4 px-6 pt-4 pb-6">
            <div>
              <Label htmlFor="traveler-name">{tr('nameLabel')}</Label>
              <Input
                id="traveler-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={tr('namePlaceholder')}
              />
            </div>
            {showAssignMeOption && (
              <div className="space-y-2 pt-4">
                <Label>{tr('assignUser')}</Label>
                <Button
                  variant="outline"
                  onClick={() => setAssignMeConfirmOpen(true)}
                  disabled={isLoading}
                >
                  {tr('assignMe')}
                </Button>
              </div>
            )}
            {editingTraveler?.user_id && (
              <div className="space-y-2 pt-4">
                <Label>{tr('userRole')}</Label>
                <Select
                  value={formUserRole}
                  onValueChange={(v) => {
                    setFormUserRole(v as UserRole)
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={tr('rolePlaceholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    {(user ? assignableRoles(user) : []).map((role) => (
                      <SelectItem key={role} value={role}>
                        {userRoleLabel(role, { ausfuehrlich: true })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {sortedGruppen.length === 0 ? (
              <div className="rounded-lg border border-subtle bg-muted/40 p-3 space-y-2">
                <p className="text-sm text-muted-foreground">{tr('noHouseholdHint')}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setShowDialog(false)
                    setEditingGroup(null)
                    setGroupForm({ name: '', urlaubStandardMitnehmen: true })
                    setShowGroupDialog(true)
                  }}
                >
                  {tr('createHousehold')}
                </Button>
              </div>
            ) : (
              <div>
                <Label>{tr('household')}</Label>
                <Select
                  value={form.gruppeId}
                  onValueChange={(v) => setForm({ ...form, gruppeId: v })}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={tr('householdPlaceholder')} />
                  </SelectTrigger>
                  <SelectContent>
                    {gruppenForSelect.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div>
              <Label>{tr('personType')}</Label>
              <Select
                value={form.personentyp}
                onValueChange={(v) => {
                  const pt = v as Personentyp
                  setForm({ ...form, personentyp: pt })
                  if (pt === 'erwachsen') {
                    setFormBerechtigungen((prev) => filterErwachsenBerechtigungen(prev))
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="erwachsen">{tr('adult')}</SelectItem>
                  <SelectItem value="kind">{tr('child')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>{tr('bodyWeight')}</Label>
              <WeightInput
                value={form.koerpergewicht}
                onChange={(_, parsed) =>
                  setForm({
                    ...form,
                    koerpergewicht: parsed != null ? String(parsed) : '',
                  })
                }
                placeholder={tr('bodyWeightPlaceholder')}
              />
              <p className="text-xs text-muted-foreground mt-1">
                {tr('bodyWeightHint')}
              </p>
            </div>
            <div>
              <Label htmlFor="traveler-farbe">{tr('color')}</Label>
              <div className="flex flex-wrap gap-2 mt-2">
                {USER_COLORS.map((color) => (
                  <button
                    key={color.id}
                    type="button"
                    className={`h-8 w-8 rounded-full border-2 ${
                      form.farbe === color.bg ? 'border-foreground' : 'border-transparent'
                    }`}
                    style={{ backgroundColor: color.bg }}
                    onClick={() => setForm({ ...form, farbe: color.bg })}
                    title={color.label}
                  />
                ))}
              </div>
            </div>
            {(form.personentyp === 'kind' ||
              (editingTraveler?.user_id && formUserRole && isMemberRole(formUserRole))) && (
              <div className="space-y-3 pt-4">
                <Label>{tr('permissions')}</Label>
                <div className="space-y-2">
                  {(form.personentyp === 'kind'
                    ? KIND_BERECHTIGUNG_OPTIONS
                    : ERWACHSEN_BERECHTIGUNG_OPTIONS
                  ).map((opt) => (
                    <div key={opt.key} className="flex items-center space-x-2">
                      <Checkbox
                        id={`perm-${opt.key}`}
                        checked={formBerechtigungen.includes(opt.key)}
                        onCheckedChange={(checked) => {
                          setFormBerechtigungen((prev) =>
                            toggleBerechtigung(prev, opt.key, checked === true)
                          )
                        }}
                      />
                      <label
                        htmlFor={`perm-${opt.key}`}
                        className="text-sm font-medium leading-none cursor-pointer"
                      >
                        {opt.label}
                      </label>
                    </div>
                  ))}
                </div>
                {showNonStandardGroupPermWarning && (
                  <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
                      aria-hidden
                    />
                    <p>{tr('permissionsWarning')}</p>
                  </div>
                )}
              </div>
            )}
            <Button
              onClick={editingTraveler ? handleUpdate : handleCreate}
              // Neue Person nur mit Haushalt des Teams
              disabled={isLoading || (!editingTraveler && !form.gruppeId)}
              className="w-full"
            >
              {isLoading ? tc('savingProgress') : editingTraveler ? tc('updateSubmit') : tc('createSubmit')}
            </Button>
          </div>
      </ResponsiveModal>

      {/* Einladung erstellen Modal */}
      <ResponsiveModal
        open={!!inviteTraveler}
        onOpenChange={(open) => !open && setInviteTraveler(null)}
        title={tr('createInvite')}
        description={tr('inviteDescription', { name: inviteTraveler?.name ?? '' })}
        contentClassName="max-w-lg"
      >
        <div className="space-y-4 px-6 pt-4 pb-6">
          {!inviteLink ? (
            <>
              <div>
                <Label>{tr('inviteRole')}</Label>
                <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as InvitableRole)}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {INVITABLE_ROLES.map((role) => (
                      <SelectItem key={role} value={role}>
                        {userRoleLabel(role, { ausfuehrlich: true })}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {(inviteTraveler?.personentyp === 'kind' || isMemberRole(inviteRole)) && (
                <div className="space-y-3 pt-4">
                  <Label>{tr('permissions')}</Label>
                  <div className="space-y-2">
                    {(inviteTraveler?.personentyp === 'kind'
                      ? KIND_BERECHTIGUNG_OPTIONS
                      : ERWACHSEN_BERECHTIGUNG_OPTIONS
                    ).map((opt) => (
                      <div key={opt.key} className="flex items-center space-x-2">
                        <Checkbox
                          id={`invite-perm-${opt.key}`}
                          checked={inviteBerechtigungen.includes(opt.key)}
                          onCheckedChange={(checked) => {
                            setInviteBerechtigungen((prev) =>
                              toggleBerechtigung(prev, opt.key, checked === true)
                            )
                          }}
                        />
                        <label htmlFor={`invite-perm-${opt.key}`} className="text-sm font-medium leading-none cursor-pointer">
                          {opt.label}
                        </label>
                      </div>
                    ))}
                  </div>
                  {showInviteNonStandardGroupPermWarning && (
                    <div className="flex gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-300"
                        aria-hidden
                      />
                      <p>{tr('permissionsWarning')}</p>
                    </div>
                  )}
                </div>
              )}
              <Button onClick={handleCreateInvite} disabled={isLoading} className="w-full">
                {isLoading ? tr('inviteCreating') : tr('createInvite')}
              </Button>
            </>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {tr('inviteShare', { name: inviteTraveler?.name ?? '' })}
              </p>
              <div className="flex gap-2">
                <Input value={inviteLink} readOnly className="font-mono text-xs" />
                <Button variant="outline" size="icon" onClick={copyInviteLink} title={tr('copyLink')}>
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <Button variant="secondary" onClick={() => setInviteTraveler(null)} className="w-full">
                {tc('close')}
              </Button>
            </>
          )}
        </div>
      </ResponsiveModal>

      {/* Haushalt anlegen/bearbeiten */}
      <ResponsiveModal
        open={showGroupDialog}
        onOpenChange={setShowGroupDialog}
        title={editingGroup ? tr('editHousehold') : tr('fabGroup')}
        contentClassName="max-w-lg"
      >
        <div className="space-y-4 px-6 pt-4 pb-6">
          <div>
            <Label htmlFor="group-name">{tr('nameLabel')}</Label>
            <Input
              id="group-name"
              value={groupForm.name}
              onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })}
              placeholder={tr('householdNamePlaceholder')}
            />
          </div>
          <div className="flex items-start space-x-2">
            <Checkbox
              id="group-urlaub-default"
              checked={groupForm.urlaubStandardMitnehmen}
              onCheckedChange={(checked) =>
                setGroupForm({ ...groupForm, urlaubStandardMitnehmen: checked === true })
              }
            />
            <div className="grid gap-1 leading-none">
              <label htmlFor="group-urlaub-default" className="text-sm font-medium cursor-pointer">
                {tr('householdPreselect')}
              </label>
            </div>
          </div>
          <Button onClick={handleSaveGroup} disabled={isLoading} className="w-full">
            {isLoading ? tc('savingProgress') : editingGroup ? tc('save') : tr('createHousehold')}
          </Button>
        </div>
      </ResponsiveModal>

      {/* Haushalt löschen */}
      <ConfirmDialog
        open={!!deleteGroupId}
        onOpenChange={(open) => !open && setDeleteGroupId(null)}
        title={tr('deleteHousehold')}
        description={tr('deleteHouseholdConfirm')}
        onConfirm={executeDeleteGroup}
        isLoading={isLoading}
      />

      {/* Mitreisender löschen – Bestätigung */}
      <ConfirmDialog
        open={!!deleteTravelerId}
        onOpenChange={(open) => !open && setDeleteTravelerId(null)}
        title={tr('deleteTraveler')}
        description={
          deleteMitKonto && deleteTarget
            ? tr('deleteLinkedDescription', { name: deleteTarget.name, email: deleteTarget.user_email ?? '–' })
            : tr('deleteTravelerConfirm')
        }
        confirmLabel={
          !deleteMitKonto
            ? tc('delete')
            : personLoeschen
              ? tr('deleteLinkedConfirmBoth')
              : tr('deleteLinkedConfirmAccess')
        }
        loadingLabel={deleteMitKonto ? tr('deleteLinkedRunning') : undefined}
        confirmDisabled={deleteMitKonto && !zugangEntziehen && !personLoeschen}
        onConfirm={executeDeleteTraveler}
        isLoading={isLoading}
      >
        {deleteMitKonto && deleteTarget && (
          <div className="space-y-4 py-2">
            <div className="flex items-start gap-3">
              <Checkbox
                id="loeschen-zugang"
                checked={zugangEntziehen}
                disabled={personLoeschen}
                onCheckedChange={(v) => setZugangEntziehen(!!v)}
                className="mt-0.5"
              />
              <div className="space-y-1">
                <Label htmlFor="loeschen-zugang" className="cursor-pointer font-medium">
                  {tr('deleteLinkedAccess')}
                </Label>
                <p className="text-sm text-muted-foreground">
                  {tr('deleteLinkedAccessHint', { email: deleteTarget.user_email ?? '–' })}
                  {!personLoeschen && ` ${tr('deleteLinkedAccessKeepHint')}`}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Checkbox
                id="loeschen-person"
                checked={personLoeschen}
                onCheckedChange={(v) => {
                  setPersonLoeschen(!!v)
                  // Person ohne entzogenen Zugang lässt sich nicht löschen
                  if (v) setZugangEntziehen(true)
                }}
                className="mt-0.5"
              />
              <div className="space-y-1">
                <Label htmlFor="loeschen-person" className="cursor-pointer font-medium">
                  {tr('deleteLinkedPerson', { name: deleteTarget.name })}
                </Label>
                <p className="text-sm text-muted-foreground">{tr('deleteLinkedPersonHint')}</p>
              </div>
            </div>
          </div>
        )}
      </ConfirmDialog>

      {/* Passwort zurücksetzen – Sicherheitsabfrage */}
      <ConfirmDialog
        open={assignMeConfirmOpen}
        onOpenChange={(open) => !open && setAssignMeConfirmOpen(false)}
        title={tr('assignTitle')}
        description={editingTraveler ? tr('assignDescription', { name: editingTraveler.name }) : ''}
        confirmLabel={tr('assignConfirm')}
        cancelLabel={tc('cancel')}
        loadingLabel={tr('assigning')}
        onConfirm={handleAssignMe}
        isLoading={isLoading}
      />

      <ConfirmDialog
        open={!!resetPasswordConfirmTraveler}
        onOpenChange={(open) => !open && setResetPasswordConfirmTraveler(null)}
        title={tr('resetTitle')}
        description={
          resetPasswordConfirmTraveler
            ? tr('resetDescription', {
                name: resetPasswordConfirmTraveler.name,
                email: resetPasswordConfirmTraveler.user_email ?? '–',
              })
            : ''
        }
        confirmLabel={tr('resetPassword')}
        cancelLabel={tc('cancel')}
        loadingLabel={tr('resetting')}
        variant="default"
        onConfirm={async () => {
          if (resetPasswordConfirmTraveler) {
            await handleResetPassword(resetPasswordConfirmTraveler)
            setResetPasswordConfirmTraveler(null)
          }
        }}
        isLoading={resettingUserId != null}
      />

      {/* Passwort zurückgesetzt – temporäres Passwort anzeigen */}
      <Dialog open={!!resetResult} onOpenChange={(open) => !open && setResetResult(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tr('passwordReset')}</DialogTitle>
            <DialogDescription>
              {tr.rich('resetDone', {
                email: resetResult?.email ?? '',
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </DialogDescription>
          </DialogHeader>
          {resetResult && (
            <div className="space-y-4">
              <div className="rounded-lg bg-gray-100 p-4 font-mono text-sm break-all select-all">
                {resetResult.temporaryPassword}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={copyResetPassword} variant="outline" className="flex items-center gap-2">
                  <Copy className="h-4 w-4" />
                  {copyFeedback ? tr('copied') : tr('copy')}
                </Button>
                {typeof navigator !== 'undefined' && 'share' in navigator && (
                  <Button onClick={shareResetPassword} variant="outline" className="flex items-center gap-2">
                    <Share2 className="h-4 w-4" />
                    {tr('share')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
