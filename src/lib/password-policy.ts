/**
 * Passwort-Regeln – client- und server-tauglich (Formulare + API-Routen).
 * Gilt nur beim Setzen eines Passworts; bestehende kürzere Passwörter funktionieren weiter.
 */

export const PASSWORD_MIN_LENGTH = 10

export const PASSWORD_MIN_LENGTH_MESSAGE = `Mindestens ${PASSWORD_MIN_LENGTH} Zeichen`

export function isPasswordLongEnough(password: string | null | undefined): password is string {
  return typeof password === 'string' && password.length >= PASSWORD_MIN_LENGTH
}
