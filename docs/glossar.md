# Glossar der Fachbegriffe

Einheitliche Begriffe für Oberfläche, Doku und Übersetzungen (#350). Die englischen Begriffe sind
Vorschläge für 2.1.

| Begriff | Bedeutung | Englisch (Vorschlag) |
|---------|-----------|----------------------|
| Urlaub | Eine Reise mit Zeitraum, Stationen und Packliste | Trip |
| Station | Aufenthalt auf einem Campingplatz innerhalb eines Urlaubs | Stay |
| Fahrtabschnitt | Strecke zwischen zwei Stationen (inkl. An-/Heimfahrt) | Leg |
| Campingplatz | Gespeicherter Platz mit Adresse, Fotos, Buchungen | Campsite |
| Merkliste | Alle gespeicherten Campingplätze, die nicht ausgeblendet sind (früher Wunschliste) | Shortlist |
| Lieblingsplatz | Besonders markierter Campingplatz, mit Stern vorn in der Liste (früher Top-Favorit) | Favourite |
| Aus der Merkliste ausblenden / Ausgeblendet | Platz bleibt gespeichert, fehlt aber in der normalen Liste; unabhängig vom Archiv | Hide from shortlist / Hidden |
| Rastplatz | Ort für eine Pause unterwegs | Rest stop |
| Mitreisende | Personen eines Haushalts, die an Urlauben teilnehmen | Travelers |
| Reisegruppe / Haushalt | Zusammengehörige Mitreisende (z. B. eine Familie) | Household |
| Ausrüstung | Stammliste aller Gegenstände | Gear |
| Packliste | Gegenstände eines Urlaubs mit Packstatus | Packing list |
| Pack-Status | Gewicht und Fortschritt je Transportmittel | Packing status |
| Pauschal | Eintrag gilt für alle bzw. eine Gruppe, nicht pro Person | Shared |
| Vorgemerkt | Von einem Kind als gepackt markiert, wartet auf Freigabe | Pending approval |
| Elternkontrolle | Recht, nach dem Kinder-Einträge freigegeben werden müssen | Parental approval |
| Transportmittel | Fahrzeug oder Anhänger, auf das Gewicht verteilt wird | Vehicle |
| Zuladung | Erlaubtes Zusatzgewicht eines Transportmittels | Payload |
| Wartung | Wiederkehrende Prüfungen und Arbeiten | Maintenance |
| Verbrauch | Zählerstände und Reichweite (Gas, Wasser, Strom …) | Consumption |
| Optimierung | Geplante Verbesserung an Ausrüstung oder Fahrzeug | Improvement |
| Vorschlag | Automatisch erkannte Empfehlung (z. B. Gegenstand ergänzen) | Suggestion |
| Zurückstellen | Hinweis im Heute-Hub bis zu einem Datum ausblenden | Snooze |
| Admin (Haushalt) | Rolle mit Verwaltungsrechten im Haushalt | Admin |
| System-Admin | Inhaber der Instanz (Integrationen, Datensicherung) | Owner |
| Standard | Rolle ohne Verwaltungsrechte | Member |

## Ab 2.0.0: Teams und Rollen

Entschieden am 12.12.2026 (#400, `docs/plan-2.0.0.md` §2, §3, §13). Bis zur Umstellung zeigt die Oberfläche noch
„Admin“, „System-Admin“ und „Standard“ (`user-role-labels.ts`); mit 2.0.0 lösen die Begriffe unten diese ab.

| Begriff | Bedeutung | Im Code | Englisch (Vorschlag) |
|---------|-----------|---------|----------------------|
| Team | Eigentümer aller Daten (Ausrüstung, Urlaube, Einstellungen, Module); ein Benutzer kann mehreren Teams angehören. **Nicht** „Haushalt“ (= Reisegruppe innerhalb eines Teams), **nicht** „Konto“ (= Benutzerkonto) | `mandant` | Team |
| Team wechseln | Aktives Team umschalten (nur bei mehreren Mitgliedschaften) | Mandanten-Wechsler | Switch team |
| Gast | Rolle: sieht nur die Urlaube, an denen einer seiner Mitreisenden teilnimmt, und packt dort für den eigenen Haushalt | `guest` | Guest |
| Gastgeber | Team, in dessen Urlaub ein Gast mitreist | – | Host |
| Mitglied | Rolle ohne Verwaltungsrechte (bisher „Standard“) | `member` | Member |
| Admin | Rolle mit Verwaltungsrechten im Team (Urlaube, Ausrüstung, Mitreisende, Einladungen) | `admin` | Admin |
| Inhaber | Rolle mit allen Rechten im Team, zusätzlich Integrationen, Datensicherung, Team umbenennen/löschen (bisher „System-Admin“) | `owner` | Owner |
| Betreiber | Betreibt die Installation: Teams anlegen und sperren, Module, Lizenzen, Kontingente; ohne Zugriff auf Inhalte eines Teams | `users.ist_betreiber` | Operator |
