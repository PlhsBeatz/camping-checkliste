/**
 * Barrierefreiheit für dnd-kit (#259): deutsche Screenreader-Ansagen und Anleitung.
 * Bedienung per Tastatur: Griff fokussieren → Leertaste/Enter aufnehmen →
 * Pfeiltasten verschieben → Leertaste/Enter ablegen, Escape bricht ab.
 */
import type { Announcements, ScreenReaderInstructions } from '@dnd-kit/core'

const announcements: Announcements = {
  onDragStart: () => 'Eintrag aufgenommen. Mit Pfeiltasten verschieben, Leertaste zum Ablegen.',
  onDragOver: ({ over }) => (over ? 'Neue Position gewählt.' : 'Außerhalb der Liste.'),
  onDragEnd: ({ over }) => (over ? 'Eintrag abgelegt.' : 'Eintrag an alter Stelle abgelegt.'),
  onDragCancel: () => 'Sortieren abgebrochen.',
}

const screenReaderInstructions: ScreenReaderInstructions = {
  draggable:
    'Zum Sortieren Leertaste oder Enter drücken, mit den Pfeiltasten verschieben und ' +
    'mit Leertaste oder Enter ablegen. Escape bricht ab.',
}

export const DND_ACCESSIBILITY_DE = { announcements, screenReaderInstructions }
