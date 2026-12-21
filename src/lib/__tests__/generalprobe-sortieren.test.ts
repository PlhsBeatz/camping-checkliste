import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { abhaengigkeitsReihenfolge, sortiereExport, zerlegeSql } from '../../../scripts/generalprobe.mjs'

/** Nachbau eines `wrangler d1 export`: Kindtabelle mit Fremdschlüssel vor ihrer Elterntabelle (Generalprobe #417) */
const EXPORT = `PRAGMA defer_foreign_keys=TRUE;
CREATE TABLE ausruestung (
    id TEXT PRIMARY KEY,
    was TEXT NOT NULL,
    transport_id TEXT,
    FOREIGN KEY (transport_id) REFERENCES transportmittel(id) ON DELETE SET NULL
);
INSERT INTO "ausruestung" ("id","was","transport_id") VALUES('a1','Stuhl; klappbar','t1');
INSERT INTO "ausruestung" ("id","was","transport_id") VALUES('a2','Zeile 1
Zeile 2 mit ''Zitat'' -- kein Kommentar','t1');
-- Kommentar; mit Semikolon
CREATE TABLE transportmittel (id TEXT PRIMARY KEY, name TEXT, updated_at TEXT);
INSERT INTO "transportmittel" ("id","name","updated_at") VALUES('t1','Wagen /* kein Kommentar */',NULL);
CREATE INDEX idx_ausruestung_transport ON ausruestung(transport_id);
CREATE TRIGGER update_transportmittel_timestamp AFTER UPDATE ON transportmittel
BEGIN
  UPDATE transportmittel SET updated_at = 'jetzt; sofort' WHERE id = NEW.id;
END;
`

function einspielen(sql: string) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(`BEGIN; ${sql} COMMIT;`)
  return db
}

/** Wie der Remote-Import von D1 im ungünstigsten Fall: jede Anweisung einzeln, Fremdschlüssel sofort geprüft */
function einspielenStreng(sql: string) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  for (const s of zerlegeSql(sql)) if (!/^PRAGMA defer_foreign_keys/i.test(s)) db.exec(s)
  return db
}

describe('Generalprobe: Export sortieren', () => {
  it('zerlegt an Semikolons außerhalb von Strings, Kommentaren und Trigger-Rümpfen', () => {
    const teile = zerlegeSql(EXPORT)
    expect(teile).toHaveLength(8)
    expect(teile[2]).toContain("'Stuhl; klappbar'")
    expect(teile[3]).toContain("''Zitat'' -- kein Kommentar")
    expect(teile[7].startsWith('CREATE TRIGGER')).toBe(true)
    expect(teile[7].trimEnd().endsWith('END;')).toBe(true)
  })

  it('der unsortierte Export scheitert mit eingeschalteten Fremdschlüsseln wie in D1', () => {
    expect(() => einspielen(EXPORT)).toThrow(/no such table: main\.transportmittel/)
  })

  it('nur Tabellen vorziehen reicht nicht: Kindzeilen vor Elternzeilen scheitern bei sofortiger Prüfung', () => {
    const teile = zerlegeSql(EXPORT)
    const kopf = (s: string) => /^(--[^\n]*\n)*(PRAGMA|CREATE TABLE)/.test(s)
    const nurTabellenVorn = [...teile.filter(kopf), ...teile.filter((s) => !kopf(s))].join('\n')
    expect(() => einspielenStreng(nurTabellenVorn)).toThrow(/FOREIGN KEY constraint failed/)
  })

  it('sortiert besteht auch die sofortige Prüfung jeder einzelnen Anweisung', () => {
    const db = einspielenStreng(sortiereExport(EXPORT).sql)
    expect(db.prepare('SELECT COUNT(*) AS n FROM ausruestung').get()).toEqual({ n: 2 })
  })

  it('Abhängigkeiten: Eltern vor Kindern, Selbstverweise zählen nicht, Zyklen werden gemeldet', () => {
    const t = (name: string, ...refs: string[]) =>
      `CREATE TABLE ${name} (id TEXT PRIMARY KEY${refs.map((r, i) => `, r${i} TEXT REFERENCES ${r}(id)`).join('')});`
    expect(
      abhaengigkeitsReihenfolge([t('kind', 'mitte'), t('mitte', 'wurzel', 'mitte'), t('wurzel')]),
    ).toEqual({ reihenfolge: ['wurzel', 'mitte', 'kind'], zyklen: [] })
    expect(abhaengigkeitsReihenfolge([t('a', 'b'), t('b', 'a')]).zyklen).toEqual(['a → b → a'])
  })

  it('sortiert: erst alle Tabellen, danach Daten nach Abhängigkeiten, Index und Trigger – Inhalte unverändert', () => {
    const { sql, anzahl, zyklen } = sortiereExport(EXPORT)
    expect(anzahl).toEqual({ anweisungen: 8, tabellen: 2 })
    expect(zyklen).toEqual([])
    const db = einspielen(sql)
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(db.prepare('SELECT was FROM ausruestung ORDER BY id').all()).toEqual([
      { was: 'Stuhl; klappbar' },
      { was: "Zeile 1\nZeile 2 mit 'Zitat' -- kein Kommentar" },
    ])
    db.exec("UPDATE transportmittel SET name = 'neu' WHERE id = 't1'")
    expect(db.prepare('SELECT updated_at FROM transportmittel').get()).toEqual({ updated_at: 'jetzt; sofort' })
    const reihenfolge = sql.split('\n').filter((z) => /^(PRAGMA|CREATE TABLE|INSERT)/.test(z)).map((z) => z.split(' ')[0])
    expect(reihenfolge).toEqual(['PRAGMA', 'CREATE', 'CREATE', 'INSERT', 'INSERT', 'INSERT'])
    // Elternzeile (transportmittel) vor den Kindzeilen
    const inserts = sql.split('\n').filter((z) => z.startsWith('INSERT'))
    expect(inserts[0]).toContain('"transportmittel"')
  })
})
