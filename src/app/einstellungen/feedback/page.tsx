'use client'

import { Suspense } from 'react'
import { ConfigPageLayout } from '@/components/config-page-layout'
import { FeedbackPage } from '@/components/feedback-page'

export default function FeedbackEinstellungenPage() {
  return (
    <ConfigPageLayout requireConfig={false}>
      {/* Suspense für useSearchParams (Deep-Link ?meldung=…) */}
      <Suspense fallback={null}>
        <FeedbackPage />
      </Suspense>
    </ConfigPageLayout>
  )
}
