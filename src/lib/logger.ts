/**
 * Kleiner strukturierter Logger für Worker/Server-Code.
 *
 * Jede Zeile ist ein JSON-Objekt (`level`, `msg`, Kontextfelder, ggf. `error`). Cloudflare
 * Workers Logs zerlegt JSON-Ausgaben in Felder – so lässt sich im Dashboard nach `route`,
 * `userId` oder `level` filtern. Im Browser funktioniert er auch, dort aber ohne Mehrwert.
 *
 * Nutzung:
 *   const log = logger.child({ route: 'POST /api/feedback' })
 *   log.error('Speichern fehlgeschlagen', error, { userId })
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

export type LogContext = Record<string, unknown>

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

function minLevel(): LogLevel {
  const raw = (typeof process !== 'undefined' ? process.env?.LOG_LEVEL : undefined)?.toLowerCase()
  return raw === 'debug' || raw === 'info' || raw === 'warn' || raw === 'error' ? raw : 'info'
}

/** Fehler in ein serialisierbares Objekt umwandeln (Error-Felder sind nicht enumerierbar). */
export function serializeError(err: unknown): Record<string, unknown> | string {
  if (err instanceof Error) {
    const out: Record<string, unknown> = { name: err.name, message: err.message }
    if (err.stack) out.stack = err.stack
    if (err.cause !== undefined) out.cause = serializeError(err.cause)
    return out
  }
  if (typeof err === 'string') return err
  try {
    return JSON.parse(JSON.stringify(err)) as Record<string, unknown>
  } catch {
    return String(err)
  }
}

function emit(level: LogLevel, msg: string, base: LogContext, err?: unknown, extra?: LogContext) {
  if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel()]) return
  const entry: Record<string, unknown> = { level, msg, ...base, ...extra }
  if (err !== undefined) entry.error = serializeError(err)
  let line: string
  try {
    line = JSON.stringify(entry)
  } catch {
    line = JSON.stringify({ level, msg, logError: 'Kontext nicht serialisierbar' })
  }
  // Passende console-Methode, damit Workers Logs das Level auch ohne JSON-Parsing kennt
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else if (level === 'debug') console.debug(line)
  else console.log(line)
}

export interface Logger {
  debug(msg: string, extra?: LogContext): void
  info(msg: string, extra?: LogContext): void
  warn(msg: string, err?: unknown, extra?: LogContext): void
  error(msg: string, err?: unknown, extra?: LogContext): void
  /** Logger mit zusätzlichem festen Kontext (z. B. Route, User-ID). */
  child(ctx: LogContext): Logger
}

function createLogger(base: LogContext): Logger {
  return {
    debug: (msg, extra) => emit('debug', msg, base, undefined, extra),
    info: (msg, extra) => emit('info', msg, base, undefined, extra),
    warn: (msg, err, extra) => emit('warn', msg, base, err, extra),
    error: (msg, err, extra) => emit('error', msg, base, err, extra),
    child: (ctx) => createLogger({ ...base, ...ctx }),
  }
}

export const logger: Logger = createLogger({})
