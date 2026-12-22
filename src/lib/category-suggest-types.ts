export type GepacktFuerVorschlag = {
  mitreisenden_typ: 'pauschal' | 'alle' | 'ausgewaehlte'
  standard_mitreisende: string[]
}

export type CategorySuggestMatch = {
  /** `null`, wenn nur „Gepackt für“ vorgeschlagen werden kann */
  kategorie_id: string | null
  begruendung: string
  quelle: 'regel' | 'ki'
  duplicate: {
    id: string
    was: string
    kategorie_id: string
  } | null
  /** Nur auf Anfrage (#473); `null` = nicht sicher, Formular bleibt bei „Alle“ */
  gepackt_fuer?: GepacktFuerVorschlag | null
}
