import { z } from 'zod'
import { zText } from '@/lib/api-handler'
import { zTextList } from '@/lib/api-schemas'

/** Gemeinsame Felder der Optimierungen-Routen (POST /api/optimierungen, PUT /api/optimierungen/[id]) */
export const zOptimierungStatus = z.enum(['idee', 'geplant', 'in_arbeit', 'erledigt', 'verworfen'])
export const zOptimierungBereich = z.enum(['ausstattung', 'sonstiges'])
export const zOptimierungPrioritaet = z.enum(['niedrig', 'mittel', 'hoch'])
export const zOptimierungFaelligkeitModus = z.enum(['naechster_urlaub', 'saisonstart', 'irgendwann'])

export const optimierungFields = {
  titel: zText(300).optional(),
  /** Freitext, nicht getrimmt; `null` leert die Notiz */
  notiz: z.string().max(10_000).nullable().optional(),
  bereich: zOptimierungBereich.optional(),
  status: zOptimierungStatus.optional(),
  prioritaet: zOptimierungPrioritaet.nullable().optional(),
  faelligkeit_modus: zOptimierungFaelligkeitModus.nullable().optional(),
  links: zTextList(50, 2000).optional(),
}
