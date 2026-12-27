import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { notFound } from 'next/navigation'
import { HilfeSeite } from '@/components/hilfe/hilfe-seite'
import { HILFE_KAPITEL, istHilfeKapitel } from '@/lib/hilfe/ziele'

type Props = { params: Promise<{ kapitel?: string[] }> }

export function generateStaticParams() {
  return [{ kapitel: [] }, ...HILFE_KAPITEL.map((name) => ({ kapitel: [name] }))]
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('hilfe')
  return { title: t('titel') }
}

/** Nutzerhandbuch in der App (`/hilfe`, `/hilfe/<kapitel>`), Texte aus `docs/handbuch/` */
export default async function HilfePage({ params }: Props) {
  const { kapitel = [] } = await params
  if (kapitel.length > 1 || (kapitel.length === 1 && !istHilfeKapitel(kapitel[0]))) notFound()
  return <HilfeSeite />
}
