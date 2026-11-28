/**
 * Excel lesen/schreiben für den Ausrüstungsimport (#324). Nur im Dialog dynamisch
 * importieren – `exceljs` ist groß und gehört nicht ins allgemeine Bundle.
 */
import type ExcelJS from 'exceljs'
import {
  EQUIPMENT_STATUS_VALUES,
  MITREISENDEN_TYP_LABELS,
  MITREISENDEN_TYPEN,
  TEMPLATE_COLUMNS,
  TEMPLATE_MARKER,
  TEMPLATE_PERSON_INSERT_AT,
  TEMPLATE_SHEET,
  toTable,
  type ImportField,
  type ParsedTable,
  type TemplateRowValues,
} from '@/lib/equipment-import'

const MARKER_SHEET = '_campcheck'
const LISTS_SHEET = 'Listen'
const HELP_SHEET = 'Hilfe'

async function loadExcel(): Promise<typeof ExcelJS> {
  const mod = await import('exceljs')
  return (mod.default ?? mod) as typeof ExcelJS
}

function cellText(v: ExcelJS.CellValue): string {
  if (v == null) return ''
  if (v instanceof Date) {
    // Excel-Datum → ISO (UTC, Excel speichert ohne Zeitzone)
    return v.toISOString().slice(0, 10)
  }
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((t) => t.text).join('')
    if ('text' in v) return String(v.text ?? '')
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue)
    if ('hyperlink' in v) return String((v as { hyperlink: string }).hyperlink)
    return ''
  }
  if (typeof v === 'number') {
    // Komma-Darstellung wie in Excel DE, damit parseWeightInput korrekt liest
    return String(v).replace('.', ',')
  }
  return String(v)
}

export interface ReadWorkbookResult {
  table: ParsedTable
  isTemplate: boolean
  sheetName: string
}

/** Erstes sichtbares Blatt (bzw. Vorlagenblatt) als Tabelle lesen. */
export async function readXlsx(buffer: ArrayBuffer): Promise<ReadWorkbookResult> {
  const Excel = await loadExcel()
  const wb = new Excel.Workbook()
  await wb.xlsx.load(buffer)
  const marker = wb.getWorksheet(MARKER_SHEET)
  const isTemplate = cellText(marker?.getCell('A1').value ?? null) === TEMPLATE_MARKER
  const sheet =
    (isTemplate ? wb.getWorksheet(TEMPLATE_SHEET) : undefined) ??
    wb.worksheets.find((ws) => ws.state === 'visible' && ws.name !== HELP_SHEET) ??
    wb.worksheets[0]
  if (!sheet) throw new Error('Die Datei enthält kein Tabellenblatt.')
  const records: string[][] = []
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const values: string[] = []
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      values[col - 1] = cellText(cell.value).trim()
    })
    records.push(Array.from(values, (v) => v ?? ''))
  })
  return { table: toTable(records), isTemplate, sheetName: sheet.name }
}

export interface TemplateStamm {
  hauptkategorien: string[]
  kategorien: string[]
  transports: string[]
  tags: string[]
  mitreisende: { id: string; name: string }[]
}

function colLetter(n: number): string {
  let s = ''
  while (n > 0) {
    const m = (n - 1) % 26
    s = String.fromCharCode(65 + m) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

/**
 * Excel-Vorlage aus den Stammdaten der Instanz: Dropdowns (Datenvalidierung) für
 * Kategorie, Transportmittel, Status, Mitreisenden-Typ, Ja-Spalten; eine Spalte je
 * Mitreisendem; Hilfe-Blatt. Optional vorbefüllt (`rows`).
 */
export async function buildTemplate(stamm: TemplateStamm, rows: TemplateRowValues[] = []): Promise<Blob> {
  const Excel = await loadExcel()
  const wb = new Excel.Workbook()
  wb.creator = 'CampCheck'
  wb.created = new Date()

  const sheet = wb.addWorksheet(TEMPLATE_SHEET, { views: [{ state: 'frozen', ySplit: 1 }] })
  const lists = wb.addWorksheet(LISTS_SHEET, { state: 'veryHidden' })
  const marker = wb.addWorksheet(MARKER_SHEET, { state: 'veryHidden' })
  marker.getCell('A1').value = TEMPLATE_MARKER

  // Spaltenaufbau: feste Spalten, Personen nach „Mitreisenden-Typ“
  type Col = { header: string; width: number; field?: ImportField; personId?: string }
  const cols: Col[] = [
    ...TEMPLATE_COLUMNS.slice(0, TEMPLATE_PERSON_INSERT_AT),
    ...stamm.mitreisende.map((m) => ({ header: m.name, width: 10, personId: m.id })),
    ...TEMPLATE_COLUMNS.slice(TEMPLATE_PERSON_INSERT_AT),
  ]
  sheet.columns = cols.map((c) => ({ header: c.header, width: c.width }))
  const header = sheet.getRow(1)
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D4F1E' } }
  header.alignment = { vertical: 'middle' }

  // Auswahllisten im versteckten Blatt
  const listDefs: [string, string[]][] = [
    ['Hauptkategorien', stamm.hauptkategorien],
    ['Kategorien', stamm.kategorien],
    ['Transportmittel', stamm.transports],
    ['Status', [...EQUIPMENT_STATUS_VALUES]],
    ['Typ', MITREISENDEN_TYPEN.map((t) => MITREISENDEN_TYP_LABELS[t])],
    ['JaNein', ['ja', 'nein']],
    ['X', ['x']],
  ]
  const ranges: Record<string, string> = {}
  listDefs.forEach(([name, values], i) => {
    const col = colLetter(i + 1)
    lists.getCell(`${col}1`).value = name
    values.forEach((v, j) => {
      lists.getCell(`${col}${j + 2}`).value = v
    })
    ranges[name] = values.length > 0 ? `${LISTS_SHEET}!$${col}$2:$${col}$${values.length + 1}` : ''
  })

  const validationFor = (c: Col): string | null => {
    if (c.personId) return ranges.X!
    switch (c.field) {
      case 'hauptkategorie':
        return ranges.Hauptkategorien || null
      case 'kategorie':
        return ranges.Kategorien || null
      case 'transport':
        return ranges.Transportmittel || null
      case 'status':
        return ranges.Status!
      case 'mitreisenden_typ':
        return ranges.Typ!
      case 'is_standard':
      case 'erst_abreisetag':
        return ranges.JaNein!
      default:
        return null
    }
  }

  // Zeilen schreiben (vorbefüllt) + Validierung für 500 Zeilen
  rows.forEach((r, i) => {
    const row = sheet.getRow(i + 2)
    cols.forEach((c, ci) => {
      const cell = row.getCell(ci + 1)
      if (c.personId) cell.value = r.personIds.includes(c.personId) ? 'x' : null
      else if (c.field) {
        const v = r.values[c.field]
        cell.value = v === undefined || v === '' ? null : v
      }
    })
  })
  const lastRow = Math.max(501, rows.length + 51)
  cols.forEach((c, ci) => {
    const formula = validationFor(c)
    if (!formula) return
    const letter = colLetter(ci + 1)
    for (let r = 2; r <= lastRow; r++) {
      sheet.getCell(`${letter}${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [formula],
        // Warnung statt Sperre: neue Kategorien/Transportmittel dürfen getippt werden
        showErrorMessage: true,
        errorStyle: 'warning',
        errorTitle: 'Neuer Wert',
        error: 'Der Wert steht nicht in der Liste. Beim Import wird er neu angelegt.',
      }
    }
  })

  // Hilfe-Blatt
  const help = wb.addWorksheet(HELP_SHEET)
  help.columns = [{ width: 24 }, { width: 90 }]
  const helpRows: [string, string][] = [
    ['CampCheck – Ausrüstungsvorlage', ''],
    ['', ''],
    ['Gegenstand', 'Pflicht. Name des Gegenstands.'],
    ['Hauptkategorie / Kategorie', 'Aus der Liste wählen oder neu eintippen – fehlende Kategorien werden beim Import angelegt.'],
    ['Transportmittel', 'Wo der Gegenstand transportiert wird. Neue Namen werden als Transportmittel angelegt (Gewichte danach ergänzen).'],
    ['Gewicht (kg)', 'Einzelgewicht, z. B. 1,5'],
    ['Anzahl', 'Standard-Anzahl (ganze Zahl)'],
    ['Status', 'Normal, Immer gepackt, Fest Installiert oder Ausgemustert'],
    ['Immer dabei', '„ja“ → kommt automatisch auf jede neue Packliste'],
    ['Erst am Abreisetag', '„ja“ → wird erst am Abreisetag gepackt'],
    ['Mitreisenden-Typ', 'Pauschal (einmal für alle), Alle (pro Person) oder Ausgewählte'],
    ['Spalten mit Namen', 'Ein „x“ bei den Personen, für die der Gegenstand gilt (Standard-Mitreisende)'],
    ['Tags', 'Mehrere mit Komma trennen'],
    ['Links', 'Mehrere mit Komma oder Leerzeichen trennen (http/https)'],
    ['Anschaffungsdatum', 'z. B. 01.05.2024 oder 2024'],
    ['', ''],
    ['Import', 'In CampCheck: Ausrüstung → ⋮ → „Aus Excel importieren“ und diese Datei wählen. Die Spalten werden ohne Zuordnung erkannt.'],
  ]
  helpRows.forEach(([a, b], i) => {
    help.getCell(`A${i + 1}`).value = a
    help.getCell(`B${i + 1}`).value = b
  })
  help.getCell('A1').font = { bold: true, size: 14 }
  for (let i = 3; i <= helpRows.length; i++) help.getCell(`A${i}`).font = { bold: true }

  const buffer = await wb.xlsx.writeBuffer()
  return new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}
