import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { buildTemplate, readXlsx } from '@/lib/equipment-import-xlsx'

const stamm = {
  hauptkategorien: ['Wohnwagen', 'Leer', 'Persönlich'],
  // Absichtlich nicht nach Hauptkategorie sortiert, „Sonstiges“ doppelt
  kategorien: [
    { titel: 'Küche', hauptkategorie: 'Wohnwagen' },
    { titel: 'Kleidung', hauptkategorie: 'Persönlich' },
    { titel: 'Sonstiges', hauptkategorie: 'Wohnwagen' },
    { titel: 'Sonstiges', hauptkategorie: 'Persönlich' },
  ],
  transports: [],
  tags: [],
  mitreisende: [{ id: 'p-anna', name: 'Anna' }],
}

describe('equipment-import-xlsx: Vorlage', () => {
  it('bietet je Zeile nur die Kategorien der gewählten Hauptkategorie an', async () => {
    const buffer = await (await buildTemplate(stamm)).arrayBuffer()
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buffer)
    const listen = wb.getWorksheet('Listen')!
    const paare = [2, 3, 4, 5, 6].map((r) => [listen.getCell(`H${r}`).value, listen.getCell(`I${r}`).value])
    expect(paare).toEqual([
      ['Wohnwagen', 'Küche'],
      ['Wohnwagen', 'Sonstiges'],
      ['Leer', null],
      ['Persönlich', 'Kleidung'],
      ['Persönlich', 'Sonstiges'],
    ])
    const formel = wb.getWorksheet('Ausrüstung')!.getCell('C7').dataValidation.formulae[0]
    expect(formel).toBe(
      'IF(COUNTIF(Listen!$H$2:$H$6,$B7)=0,Listen!$B$2:$B$4,OFFSET(Listen!$I$1,MATCH($B7,Listen!$H$2:$H$6,0),0,COUNTIF(Listen!$H$2:$H$6,$B7),1))'
    )
  })

  it('lässt sich ohne Stammdaten erzeugen und wieder einlesen', async () => {
    const leer = { hauptkategorien: [], kategorien: [], transports: [], tags: [], mitreisende: [] }
    const zeile = { values: { was: 'Topf', hauptkategorie: 'Wohnwagen', kategorie: 'Küche' }, personIds: [] }
    const r = await readXlsx(await (await buildTemplate(leer, [zeile])).arrayBuffer())
    expect(r.isTemplate).toBe(true)
    expect(r.table.rows[0]!.slice(0, 3)).toEqual(['Topf', 'Wohnwagen', 'Küche'])
  })
})
