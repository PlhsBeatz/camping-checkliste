/**
 * Fehlerantwort im einheitlichen Format `{ success: false, code, error[, fields] }` (#347).
 * Eigenes Modul ohne Auth-Abhängigkeiten, damit auch `api-auth.ts`, `integration-auth.ts` und die
 * Routen ohne `withAuth` (Login, Token-Endpunkte, Cron) es nutzen können; `api-handler.ts` exportiert es weiter.
 */

import { NextResponse } from 'next/server'
import {
  API_ERROR_DEFAULT_MESSAGES,
  type ApiErrorCode,
  type ApiFieldError,
} from '@/lib/api-error-codes'

export function apiErrorResponse(
  status: number,
  code: ApiErrorCode,
  message: string = API_ERROR_DEFAULT_MESSAGES[code],
  fields?: ApiFieldError[],
  init?: { headers?: HeadersInit }
): NextResponse {
  return NextResponse.json(
    { success: false, code, error: message, ...(fields?.length ? { fields } : {}) },
    { status, headers: init?.headers }
  )
}
