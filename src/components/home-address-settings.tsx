'use client'

import { apiFehlertext } from '@/lib/api-fehlertext'
import { useState, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useAuth, useModulAktiv } from '@/components/auth-provider'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Button } from '@/components/ui/button'
import { HomeAddressAutocomplete } from '@/components/home-address-autocomplete'
import { offlineQueryFn } from '@/lib/api-query'
import { queryKeys } from '@/lib/query-keys'
import { getCachedHomeLocation } from '@/lib/offline-sync'
import { cacheHomeLocation } from '@/lib/offline-db'
import { Home } from 'lucide-react'

type HomeLocation = {
  heimat_adresse: string | null
  heimat_lat: number | null
  heimat_lng: number | null
}

export function HomeAddressSettings() {
  const t = useTranslations('standort.heimat')
  const { user, loading } = useAuth()
  const googleAn = useModulAktiv('google_dienste')
  const [homeAddress, setHomeAddress] = useState('')
  const [homeLat, setHomeLat] = useState<number | null>(null)
  const [homeLng, setHomeLng] = useState<number | null>(null)
  const [homeSaving, setHomeSaving] = useState(false)
  const [homeError, setHomeError] = useState<string | null>(null)
  const [homeSuccess, setHomeSuccess] = useState(false)

  const queryClient = useQueryClient()
  const homeKey = queryKeys.profile.homeLocation(user?.id ?? null)
  const homeQuery = useQuery({
    queryKey: homeKey,
    enabled: !loading && !!user,
    queryFn: offlineQueryFn<HomeLocation>({
      url: '/api/profile/home-location',
      cacheWrite: (d) =>
        cacheHomeLocation({
          heimat_adresse: d.heimat_adresse ?? null,
          heimat_lat: d.heimat_lat,
          heimat_lng: d.heimat_lng,
        }),
      cacheRead: getCachedHomeLocation,
    }),
  })
  const homeLoading = homeQuery.isFetching

  // Geladene (bzw. nach Reconnect neu geladene) Adresse ins Formular übernehmen
  useEffect(() => {
    const d = homeQuery.data
    if (!d) return
    setHomeAddress(d.heimat_adresse ?? '')
    setHomeLat(d.heimat_lat)
    setHomeLng(d.heimat_lng)
  }, [homeQuery.data])

  useEffect(() => {
    if (homeQuery.isError) setHomeError(t('loadFailed'))
  }, [homeQuery.isError, t])

  const handleSaveHomeLocation = async () => {
    setHomeSaving(true)
    setHomeError(null)
    setHomeSuccess(false)
    try {
      const res = await fetch('/api/profile/home-location', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          heimatAdresse: homeAddress,
          lat: homeLat,
          lng: homeLng,
        }),
      })
      const data = (await res.json()) as { success?: boolean; error?: string }
      if (!res.ok || !data.success) {
        setHomeError(apiFehlertext(data) ?? t('saveFailed'))
        return
      }
      setHomeSuccess(true)
      queryClient.setQueryData<HomeLocation>(homeKey, {
        heimat_adresse: homeAddress || null,
        heimat_lat: homeLat,
        heimat_lng: homeLng,
      })
    } catch (error) {
      console.error('Failed to save home location:', error)
      setHomeError(t('saveFailed'))
    } finally {
      setHomeSaving(false)
    }
  }

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Home className="h-5 w-5" />
          {t('title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 min-w-0">
        <p className="text-sm text-muted-foreground">
          {t('intro')}
        </p>
        <div className="space-y-2 min-w-0">
          <label className="text-sm font-medium" htmlFor="heimat_adresse">
            {t('address')}
          </label>
          <div className="min-w-0 w-full">
            {loading || homeQuery.isLoading ? (
              <Skeleton className="h-10 w-full" />
            ) : (
              <HomeAddressAutocomplete
                id="heimat_adresse"
                value={homeAddress}
                onChange={(v) => {
                  setHomeAddress(v)
                  setHomeSuccess(false)
                }}
                onResolve={(r) => {
                  setHomeAddress(r.address)
                  setHomeLat(r.lat)
                  setHomeLng(r.lng)
                  setHomeSuccess(false)
                }}
                placeholder={t('placeholder')}
              />
            )}
          </div>
        </div>
        {googleAn && !homeQuery.isLoading && homeAddress.trim() && homeLat === null && (
          <p className="text-sm text-muted-foreground">{t('auswaehlen')}</p>
        )}
        {homeError && <p className="text-sm text-destructive">{homeError}</p>}
        {homeSuccess && !homeError && (
          <p className="text-sm text-emerald-700">
            {t('saved')}
          </p>
        )}
        <Button
          type="button"
          onClick={handleSaveHomeLocation}
          disabled={homeSaving || homeLoading}
          className="w-full sm:w-auto"
        >
          {homeSaving ? t('saving') : t('save')}
        </Button>
      </CardContent>
    </Card>
  )
}
