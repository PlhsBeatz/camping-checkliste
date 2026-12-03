# Staging-Umgebung

Zweiter Worker `camping-packliste-app-staging` mit eigener D1 (`camping-db-staging`), eigenem
R2-Bucket (`camping-packliste-photos-staging`) und eigener Durable Object. Konfiguration:
`env.staging` in [`wrangler.jsonc`](../wrangler.jsonc). Kostet im Free-Tier nichts extra
(Requests und D1-Kontingent teilen sich beide Worker).

Staging hat **keine Crons** (keine Push-Erinnerungen, Recherchen oder Backups) und keine
E-Mail-Weiterleitung.

## Deployen

| Weg | Wann |
|---|---|
| PR mit Label **`staging`** versehen | PR vor dem Merge testen; jeder weitere Push deployt neu. Die URL steht als Kommentar im PR. |
| Actions → **Deploy Staging** → *Run workflow* → Branch wählen | beliebigen Branch testen |
| Push auf Branch `staging` | dauerhafter Test-Branch |
| **Automatisch** nach jedem erfolgreichen Produktiv-Deploy (Release) | Staging läuft danach mit dem veröffentlichten Stand von `main` |

Es gibt nur eine Staging-Umgebung – der letzte Deploy gewinnt. Migrationen aus einem PR landen in
der Staging-DB und bleiben dort, auch wenn der PR verworfen wird. Dann Staging neu aufsetzen
(Schritt 3 mit frischer DB).

## Einrichtung (einmalig, von Hand)

### 1. Ressourcen anlegen

```powershell
pnpm exec wrangler d1 create camping-db-staging
```

```powershell
pnpm exec wrangler r2 bucket create camping-packliste-photos-staging
```

Erledigt am 21.11.2026 – die `database_id` steht in `wrangler.jsonc` unter `env.staging`. Bei einem
Neuaufbau die neue ID von `d1 create` dort eintragen.

### 2. Secrets

Pflicht ist nur ein **eigenes** `JWT_SECRET` (nicht das aus Produktion – sonst gelten Logins übergreifend):

```powershell
pnpm exec wrangler secret put JWT_SECRET --env staging
```

Optional, je nachdem was getestet werden soll: `GOOGLE_MAPS_API_KEY`, `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `OPENROUTER_API_KEY`. **Nicht** setzen: `GITHUB_TOKEN`
(Feedback würde echte Issues anlegen) und `INTEGRATION_CRON_SECRET`.

Für Karten im Browser muss der Google-Maps-Schlüssel (`NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`) die
Staging-Domain `camping-packliste-app-staging.<konto>.workers.dev` als erlaubten Referrer haben.

### 3. Schema übernehmen

Die Migrationskette in `migrations/` baut keine frische DB auf (siehe [`migrations/README.md`](../migrations/README.md)). Deshalb das Schema aus Produktion übernehmen – inklusive des Stands der
angewendeten Migrationen, damit danach nur neue Migrationen laufen:

```powershell
pnpm exec wrangler d1 export camping-db --remote --no-data --output staging-schema.sql
```

```powershell
pnpm exec wrangler d1 export camping-db --remote --table d1_migrations --no-schema --output staging-migrations.sql
```

```powershell
pnpm exec wrangler d1 execute camping-db-staging --remote --env staging --file staging-schema.sql
```

```powershell
pnpm exec wrangler d1 execute camping-db-staging --remote --env staging --file staging-migrations.sql
```

```powershell
pnpm exec wrangler d1 migrations list camping-db-staging --remote --env staging
```

Der letzte Befehl sollte „No migrations to apply“ melden.

**Achtung:** Vor dem Schema-Import kein `wrangler d1 migrations list/apply` gegen die leere DB
ausführen – das legt eine leere `d1_migrations` an, und der Import scheitert mit
„table d1_migrations already exists“. Dann `DROP TABLE d1_migrations` auf der Staging-DB und neu starten. (Lokal mit `--local` durchgespielt:
66 Tabellen, danach keine offenen Migrationen.) Die beiden `.sql`-Dateien danach löschen.

### 4. Erster Deploy und Admin

1. Label `staging` im Repo anlegen (einmalig): Issues → Labels → *New label*.
2. Actions → **Deploy Staging** → *Run workflow* auf `main`.
3. Staging-URL öffnen, `/bootstrap` aufrufen und einen Admin anlegen.

### 5. Testdaten

- **Leer starten:** Stammdaten (Kategorien, Transportmittel …) über die App anlegen.
- **Mit Produktionsdaten:** ein Backup aus R2 herunterladen (siehe [backup.md](backup.md)) und
  in Staging unter *Einstellungen → Datensicherung* importieren. Es enthält auch die Benutzer –
  danach gelten die Produktions-Passwörter, der Bootstrap-Admin bleibt zusätzlich bestehen.
  Fotos sind nicht enthalten (liegen im Produktions-Bucket).

Staging ist öffentlich erreichbar (Login nötig). Mit Produktionsdaten also nur ein eigenes,
starkes Passwort verwenden und Staging nicht weitergeben.

## Lokal gegen die Staging-Konfiguration

```powershell
pnpm exec wrangler d1 migrations list camping-db-staging --local --env staging
```

`--env staging` funktioniert mit allen Wrangler-Befehlen; ohne `--remote` bleibt alles lokal.
