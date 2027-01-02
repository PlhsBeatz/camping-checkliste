type KlickAusserhalb = CustomEvent<{ originalEvent: PointerEvent }>

/** Eine Meldung (oben sonner, unten `ErfolgsMeldung`) liegt über dem Dialog, gehört aber nicht dazu: Wegklicken darf ihn nicht schließen. */
export function dialogBeiMeldungOffenLassen(event: KlickAusserhalb): void {
  const ziel = event.detail.originalEvent.target
  if (ziel instanceof Element && ziel.closest('[data-sonner-toaster], [data-erfolgsmeldung]')) event.preventDefault()
}
