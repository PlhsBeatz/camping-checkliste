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
| Person / Personen | Alle, für die gepackt wird; im Urlaub als Frage „Wer fährt mit?“. Früher „Mitreisende“, im Code weiter `mitreisende` | Person / People |
| Haushalt | Zusammengehörige Personen (z. B. eine Familie) | Household |
| Ausrüstung | Stammliste aller Gegenstände | Gear |
| Packliste | Gegenstände eines Urlaubs mit Packstatus | Packing list |
| Pack-Status | Gewicht und Fortschritt je Fahrzeug und Box | Packing status |
| Gemeinsam | Ein Haken für alle bzw. einen Haushalt, nicht pro Person. Im Code und in der Excel-Vorlage weiter `pauschal` | Shared |
| Bestimmte Personen | „Gepackt für“ nur ausgewählte Personen (früher „Individuell“) | Selected people |
| Sammelgewicht | Ein Gewicht für viele kleine Sachen einer Kategorie (früher „Pauschalgewicht“) | Combined weight |
| Immer dabei | Kommt auf jede neue Packliste (früher „Als Standard“) | Always included |
| Bleibt im Fahrzeug | Liegt immer drin, steht nur auf Wunsch auf der Packliste (früher „Immer gepackt“, „Dauerausstattung“; gespeicherter Wert unverändert) | Stays in the vehicle |
| Fest eingebaut | Zählt nur zum Gewicht (gespeicherter Wert „Fest Installiert“) | Built in |
| Nur für diese Packliste | Eintrag ohne Gegenstand in der Ausrüstung (früher „temporär“) | This list only |
| Entweder-oder | Gegenstände, von denen meist nur einer mitkommt | Either/or |
| Tag | Merkmal, nach dem die Packliste zusammengestellt wird (nicht „Label“) | Tag |
| Vorgemerkt | Von einem Kind als gepackt markiert, wartet auf Freigabe | Pending approval |
| Eltern bestätigen das Abhaken | Recht, nach dem Kinder-Einträge freigegeben werden müssen (früher „Elternkontrolle“) | Parental approval |
| Fahrzeuge & Co. | Auto, Wohnwagen, Anhänger, Dachbox … in Einstellungen und Urlaub (früher „Transportmittel“, im Code weiter `transportmittel`) | Vehicles & more |
| Boxen & Träger | Gruppe für Dachbox, Heckträger usw. | Boxes & racks |
| Packort | Worin ein Gegenstand liegt (am Gegenstand und auf der Packliste) | Packed in |
| Leergewicht | Gewicht ohne Beladung (nicht „Eigengewicht“) | Empty weight |
| Zuladung | Erlaubtes Zusatzgewicht eines Fahrzeugs | Payload |
| Wartung | Wiederkehrende Prüfungen und Arbeiten | Maintenance |
| Termin | Eintrag in der Wartung (früher „Fälligkeit“) | Due item |
| Erledigt | Termin abschließen, danach gilt das nächste Datum (früher „Quittieren“). „Gesehen“ steht nur noch bei älteren Einträgen im Verlauf | Done |
| Verlauf | Was mit einem Termin bisher passiert ist (früher „Historie“) | History |
| Verbrauchsart | Was gemessen wird: Gas, Wasser, Strom … (früher „Medium“) | Consumption type |
| Lieber meiden | Schlecht bewerteter Rastplatz (früher „No-Go“) | Avoid |
| Verbrauch | Zählerstände und Reichweite (Gas, Wasser, Strom …) | Consumption |
| Optimierung | Geplante Verbesserung an Ausrüstung oder Fahrzeug | Improvement |
| Vorschlag | Automatisch erkannte Empfehlung (z. B. Gegenstand ergänzen) | Suggestion |
| Später erinnern / Für später | Hinweis auf „Heute“ bis zu einem Datum ausblenden (früher „Zurückstellen“) | Snooze |
| Admin (Haushalt) | Rolle mit Verwaltungsrechten im Haushalt | Admin |
| System-Admin | Inhaber der Instanz (Integrationen, Datensicherung) | Owner |
| Standard | Rolle ohne Verwaltungsrechte | Member |

## Anrede

Kein „Sie“ (#580). **du** für alles, was nur die eigene Person betrifft (Konto, Passwort, Standort, Benachrichtigungen, Rückfragen),
**ihr** für alles Gemeinsame (Urlaube, Ausrüstung, Packliste, leere Seiten). Kurze Rückfragen ohne Anrede: „„Topf“ löschen?“.
„Reise“ nur in der Statistik und im Reiseplan, sonst „Urlaub“.

## Ab 2.0.0: Teams und Rollen

Entschieden am 12.12.2026 (#400, `docs/plan-2.0.0.md` §2, §3, §13). Bis zur Umstellung zeigt die Oberfläche noch
„Admin“, „System-Admin“ und „Standard“ (`user-role-labels.ts`); mit 2.0.0 lösen die Begriffe unten diese ab.

| Begriff | Bedeutung | Im Code | Englisch (Vorschlag) |
|---------|-----------|---------|----------------------|
| Team | Eigentümer aller Daten (Ausrüstung, Urlaube, Einstellungen, Module); ein Benutzer kann mehreren Teams angehören. **Nicht** „Haushalt“ (= Reisegruppe innerhalb eines Teams), **nicht** „Konto“ (= Benutzerkonto) | `mandant` | Team |
| Team wechseln | Aktives Team umschalten (nur bei mehreren Mitgliedschaften) | Mandanten-Wechsler | Switch team |
| Gast | Rolle: sieht nur die Urlaube, an denen eine seiner Personen teilnimmt, und packt dort für den eigenen Haushalt | `guest` | Guest |
| Gastgeber | Team, in dessen Urlaub ein Gast mitreist | – | Host |
| Mitglied | Rolle ohne Verwaltungsrechte (bisher „Standard“) | `member` | Member |
| Admin | Rolle mit Verwaltungsrechten im Team (Urlaube, Ausrüstung, Personen, Einladungen) | `admin` | Admin |
| Inhaber | Rolle mit allen Rechten im Team, zusätzlich Integrationen, Datensicherung, Team umbenennen/löschen (bisher „System-Admin“) | `owner` | Owner |
| Betreiber | Betreibt die Installation: Teams anlegen und sperren, Module, Lizenzen, Kontingente; ohne Zugriff auf Inhalte eines Teams | `users.ist_betreiber` | Operator |
