/** „Später weitermachen“ im Einrichtungsassistenten: gilt je Team bis zum Schließen des Tabs bzw. der App */
const schluessel = (mandantId: string | undefined) => `campcheck.einrichtung.spaeter.${mandantId ?? ''}`

export function merkeEinrichtungSpaeter(mandantId: string | undefined): void {
  try {
    sessionStorage.setItem(schluessel(mandantId), '1')
  } catch {
    // Speicher gesperrt (privater Modus): dann erscheint der Assistent beim nächsten Aufruf erneut
  }
}

export function einrichtungSpaeterGemerkt(mandantId: string | undefined): boolean {
  try {
    return sessionStorage.getItem(schluessel(mandantId)) === '1'
  } catch {
    return false
  }
}
