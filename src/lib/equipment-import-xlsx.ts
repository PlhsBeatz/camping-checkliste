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
  /** Kategorien samt Hauptkategorie – die Vorlage bietet nur die der gewählten Hauptkategorie an */
  kategorien: { titel: string; hauptkategorie: string }[]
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
    ['Kategorien', [...new Set(stamm.kategorien.map((k) => k.titel))]],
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

  // Kategorien je Hauptkategorie als zusammenhängende Blöcke: Spalte 1 Hauptkategorie, Spalte 2 Kategorie.
  // Hauptkategorien ohne Kategorie bekommen eine leere Zeile, damit ihre Auswahl leer bleibt.
  const paare = stamm.hauptkategorien.flatMap((hk) => {
    const titel = stamm.kategorien.filter((k) => k.hauptkategorie === hk).map((k) => k.titel)
    return (titel.length > 0 ? titel : ['']).map((k) => [hk, k] as const)
  })
  const spalteHk = colLetter(listDefs.length + 1)
  const spalteKat = colLetter(listDefs.length + 2)
  lists.getCell(`${spalteHk}1`).value = 'Kategorien je Hauptkategorie'
  paare.forEach(([hk, k], i) => {
    lists.getCell(`${spalteHk}${i + 2}`).value = hk
    lists.getCell(`${spalteKat}${i + 2}`).value = k || null
  })
  const bereich = (spalte: string) => `${LISTS_SHEET}!$${spalte}$2:$${spalte}$${paare.length + 1}`
  const buchstabe = (field: ImportField) => colLetter(cols.findIndex((c) => c.field === field) + 1)

  /** Ohne oder mit neu getippter Hauptkategorie alle Kategorien, sonst nur den passenden Block */
  const kategorieFormel = (zeile: number) => {
    const hk = `$${buchstabe('hauptkategorie')}${zeile}`
    return (
      `IF(COUNTIF(${bereich(spalteHk)},${hk})=0,${ranges.Kategorien},` +
      `OFFSET(${LISTS_SHEET}!$${spalteKat}$1,MATCH(${hk},${bereich(spalteHk)},0),0,COUNTIF(${bereich(spalteHk)},${hk}),1))`
    )
  }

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
    const kategorie = c.field === 'kategorie'
    for (let r = 2; r <= lastRow; r++) {
      sheet.getCell(`${letter}${r}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [kategorie ? kategorieFormel(r) : formula],
        // Warnung statt Sperre: neue Kategorien/Transportmittel dürfen getippt werden
        showErrorMessage: true,
        errorStyle: 'warning',
        errorTitle: 'Neuer Wert',
        error: kategorie
          ? 'Diese Kategorie gibt es in der gewählten Hauptkategorie nicht. Beim Import wird sie dort neu angelegt.'
          : 'Der Wert steht nicht in der Liste. Beim Import wird er neu angelegt.',
      }
    }
  })

  // Hauptkategorie nachträglich geändert: Excel prüft die Kategorie nicht erneut, deshalb orange hinterlegen
  if (ranges.Kategorien) {
    const hk = `$${buchstabe('hauptkategorie')}2`
    const k = `$${buchstabe('kategorie')}2`
    sheet.addConditionalFormatting({
      ref: `${k.replaceAll('$', '')}:${buchstabe('kategorie')}${lastRow}`,
      rules: [
        {
          type: 'expression',
          priority: 1,
          formulae: [
            `AND(${hk}<>"",${k}<>"",COUNTIF(${bereich(spalteKat)},${k})>0,` +
              `COUNTIFS(${bereich(spalteHk)},${hk},${bereich(spalteKat)},${k})=0)`,
          ],
          style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFD9A8' } } },
        },
      ],
    })
  }

  // Hilfe-Blatt
  const help = wb.addWorksheet(HELP_SHEET)
  help.columns = [{ width: 24 }, { width: 90 }]
  const helpRows: [string, string][] = [
    ['CampCheck – Ausrüstungsvorlage', ''],
    ['', ''],
    ['Gegenstand', 'Pflicht. Name des Gegenstands.'],
    ['Hauptkategorie / Kategorie', 'Erst die Hauptkategorie wählen, dann zeigt die Kategorie nur die passenden Einträge. Neue Namen einfach eintippen, der Import legt sie an.'],
    ['Kategorie orange', 'Die Kategorie gehört zu einer anderen Hauptkategorie. Neu auswählen, sonst legt der Import sie zusätzlich an.'],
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
