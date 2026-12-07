export const CHECKLISTE_HUB_ANLAESSE = [
  'keine',
  'abfahrt',
  'ankunft',
  'einwintern',
  'auswintern',
] as const

export type ChecklisteHubAnlass = (typeof CHECKLISTE_HUB_ANLAESSE)[number]

// Anzeigenamen: messages/de.json → checklisten.hubAnlass (#350)

export function isChecklisteHubAnlass(v: unknown): v is ChecklisteHubAnlass {
  return (
    typeof v === 'string' &&
    (CHECKLISTE_HUB_ANLAESSE as readonly string[]).includes(v)
  )
}

export function normalizeHubAnlass(v: unknown): ChecklisteHubAnlass {
  return isChecklisteHubAnlass(v) ? v : 'keine'
}
