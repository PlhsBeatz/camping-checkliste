/** Woran es liegt, wenn VAPID auf dem Server nicht bereit ist (Client + Server). */

export type VapidDiagnostics = {
  cloudflareContextAvailable: boolean
  publicKeyFromProcessEnv: boolean
  publicKeyFromCloudflareEnv: boolean
  privateKeyFromProcessEnv: boolean
  privateKeyFromCloudflareEnv: boolean
  subjectFromProcessEnv: boolean
  subjectFromCloudflareEnv: boolean
}

export type VapidConfigStatusHint = {
  publicKey?: string | null
  enabled?: boolean
  privateKeyConfigured?: boolean
  privateKeyParseFailed?: boolean
  keyPairMatch?: boolean
  diagnostics?: VapidDiagnostics
}

function isDevEnvironment(): boolean {
  return process.env.NODE_ENV === 'development'
}

/** Textschlüssel unter `push.einrichtung` */
export type VapidSetupProblem =
  | 'privateKeyUngueltigDev'
  | 'privateKeyUngueltig'
  | 'schluesselpaar'
  | 'schluesselNichtGelesen'
  | 'privateKeyFehlt'
  | 'publicKeyFehlt'
  | 'subjectFehlt'
  | 'schluesselFehlenDev'
  | 'nichtKonfiguriert'

export function vapidSetupProblem(status: VapidConfigStatusHint): VapidSetupProblem {
  if (status.privateKeyParseFailed) {
    return isDevEnvironment() ? 'privateKeyUngueltigDev' : 'privateKeyUngueltig'
  }

  if (!status.keyPairMatch && status.privateKeyConfigured && status.publicKey) {
    return 'schluesselpaar'
  }

  const d = status.diagnostics
  if (d && !isDevEnvironment()) {
    const publicOk = d.publicKeyFromProcessEnv || d.publicKeyFromCloudflareEnv
    const privateOk = d.privateKeyFromProcessEnv || d.privateKeyFromCloudflareEnv

    if (!publicOk && !privateOk) return 'schluesselNichtGelesen'
    if (publicOk && !privateOk) return 'privateKeyFehlt'
    if (!publicOk && privateOk) return 'publicKeyFehlt'
    if (!d.subjectFromProcessEnv && !d.subjectFromCloudflareEnv) return 'subjectFehlt'
  }

  return isDevEnvironment() ? 'schluesselFehlenDev' : 'nichtKonfiguriert'
}
