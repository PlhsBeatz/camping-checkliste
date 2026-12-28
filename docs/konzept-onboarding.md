# Konzept: Einrichtungsassistent für neue Teams

Stand: 27.12.2026 · Status: **umgesetzt** · Entwurf der Bildschirme:
[CampCheck – Einrichtungsassistent](https://claude.ai/artifact/LNSYE7kDAaBPgFZPJUfmTC)

## 1. Ausgangslage

Was vor dem Assistenten passierte, wenn ein Team entstand:

| Wann | Was angelegt wird | Wo im Code |
|---|---|---|
| Betreiber legt Team an | Team und Standard-Haushalt | `legeMandantAn` in `src/lib/betrieb/mandanten.ts` |
| Betreiber lädt Inhaber ein | Eine Person im Standard-Haushalt, Einladungslink | `ladeInhaberEin`, ebenda |
| Erster Start des Inhabers | Dialog: Reiseart und Detailgrad, daraus Kategorien und Ausrüstung | `onboarding-dialog.tsx`, `POST /api/onboarding` |

Danach fehlten weitere Personen, Fahrzeuge, Heimatadresse und Urlaub. Alle Module waren aus. Einen Hinweis darauf gab es nicht.

### Lücken (alle geschlossen; Nr. 2 mit Migration 0099)

1. **Starter-Ausrüstung kommt nicht in die Packliste.** Der Import setzt weder „Immer dabei“ (`is_standard`) noch Tags.
   Der Generator sucht aber genau danach (`getEquipmentByTags`) und findet in einem neuen Team nichts.
2. **Fahrzeugnamen sind teamübergreifend eindeutig.** `transportmittel.name` ist `UNIQUE` ohne `mandant_id`. Hat ein Team
   schon ein „Auto“, scheitert das Anlegen im nächsten Team mit einem allgemeinen Fehler. Im Assistenten träfe das fast jedes Team.
3. **Starter-Ausrüstung hat keinen Packort.** Ohne `transport_id` zählt sie bei keinem Fahrzeug zur Zuladung.
4. **Wohnwagen fehlt im neuen Urlaub.** Automatisch vorgewählt wird nur ein einzelnes Zugfahrzeug. Alle anderen brauchen
   `urlaub_standard = 1`.
5. **Die Heimatadresse lädt Google auch bei ausgeschaltetem Modul.** `HomeAddressAutocomplete` prüft `google_dienste` nicht,
   anders als die Adresssuche bei Campingplätzen.

## 2. Leitlinien

- **Vier Pflichtschritte, vier Extras.** Nach den Pflichtschritten ist die App voll benutzbar.
- **Jeder Schritt speichert sofort.** Abbrechen kostet nichts, der Assistent macht an derselben Stelle weiter.
- **Niemand wird ausgesperrt.** Pflicht heißt: kein „Überspringen“, aber jederzeit „Später weitermachen“.
- **Vorschläge statt leerer Felder.** Reiseart bestimmt Fahrzeugtypen, Ausrüstung und Module.
- **Nur fragen, was jetzt nützt.** Alles andere bleibt in den Einstellungen.

## 3. Ablauf

Technische Kette: Haushalt → Personen → Fahrzeuge → Ausrüstung → Urlaub → Packliste.

### Grundlagen (Pflicht)

| Nr. | Schritt | Eingaben | Braucht vorher | Ergebnis |
|---|---|---|---|---|
| 1 | Unterwegs mit | Wohnwagen, Wohnmobil oder Zelt | – | Auswahl im Einrichtungsstand |
| 2 | Personen | Haushaltsname, Namen, „Kind“ | Haushalt | `mitreisende`; Haushalt umbenannt |
| 3 | Fahrzeuge | Zulässiges Gesamtgewicht (F.2), Leergewicht (G) | Schritt 1, Haushalt | `transportmittel` mit `urlaub_standard = 1` |
| 4 | Ausrüstung | Detailgrad, Bereiche, Packort, „In jede neue Packliste“ | Schritte 1 und 3 | Kategorien und Gegenstände |

**Warum diese Reihenfolge**

- Die Reiseart zuerst: Sie ist leicht zu beantworten und füllt Schritt 3 und 4 vor.
- Personen vor Fahrzeugen: Technisch reicht beiden der Haushalt. Menschen sind aber der leichtere Einstieg als Gewichte.
- Ausrüstung zuletzt: Nur so kann sie direkt einen Packort bekommen.

**Kategorien** sind kein eigener Schritt. Sie entstehen mit der Ausrüstung. Wer keine Vorlage will, wählt „Nur Kategorien“
oder den vorhandenen Excel-Import.

**Unbekannte Gewichte:** Die Datenbank verlangt beide Werte. „Mit Schätzwerten weiter“ trägt typische Werte ein und merkt
sich das. „Heute“ erinnert, bis echte Werte da sind. Die Schätzwerte stehen in Abschnitt 7.

### Zwischenstand „Ihr seid startklar“

Zeigt, was angelegt wurde. Von hier geht es zu den Extras oder direkt in die App. Ab hier gilt das Onboarding als erledigt
(`onboarding_erledigt_am`).

### Extras (einzeln überspringbar)

| Nr. | Schritt | Nutzen | Besonderheit |
|---|---|---|---|
| 1 | Heimatadresse | Strecke und Fahrzeit zu jedem Platz | Gehört zum **Konto**, nicht zum Team. Google nur nach Zustimmung. Entfällt, wenn `google_dienste` nicht wählbar ist |
| 2 | Funktionen | Nur sehen, was man braucht | Nur für Inhaber. Zeigt nur wählbare Module, entfällt ohne wählbares Modul |
| 3 | Mitpacker | Jeder hakt die eigenen Sachen ab | Einladungslink je Person, 14 Tage gültig, wird von Hand geteilt |
| 4 | Erster Urlaub | Endet mit der gefüllten Packliste | Name, Anreise und Abreise nötig, sobald man den Schritt nutzt |

Der Urlaub steht am Schluss, weil er alles davor verwendet und direkt in die Packliste führt.

### Sperren des Betreibers

Ein Modul ist **wählbar**, wenn es nicht gesperrt (`gesperrt`) und auf der Installation eingerichtet ist (`verfuegbar`).
Beides liefert `ladeModulStand` schon heute. Das gilt für alle zehn Module, auch für `google_dienste`: Der Schlüssel macht es auf der
Installation verfügbar, danach schaltet es jedes Team einzeln ein, und der Betreiber kann es je Team sperren. Der Assistent bietet nur an, was der Inhaber wirklich einschalten kann:

| Situation | Verhalten |
|---|---|
| Einzelne Module gesperrt | Sie fehlen in „Funktionen“, auch in der Vorauswahl. Eine Zeile weist darauf hin, dass nicht alles freigegeben ist |
| Alle zehn Module nicht wählbar | „Funktionen“ entfällt, wegen `google_dienste` auch „Heimatadresse“ |
| `google_dienste` nicht wählbar | Schritt „Heimatadresse“ entfällt: Koordinaten kommen nur aus der Google-Adresssuche, ohne sie gibt es keine Strecken |
| KI-Module gesperrt | „Buchungsimport“ und „KI-Recherche“ fehlen |
| Sperre kommt während der Einrichtung | Server lehnt ab (409), der Assistent lädt den Stand neu und blendet das Modul aus |
| Sperre wird später aufgehoben | Keine neue Aufforderung. Das Modul steht in den Einstellungen |

Allein im Haushalt entfällt „Mitpacker“. Zählung („Extra 1 von 3“), Fortschritt, Zusammenfassung und die Karte auf „Heute“ richten sich nach den verbliebenen
Schritten. Entfallene Schritte gelten nicht als offen. Das Kontingent spielt hier keine Rolle: Ist es
aufgebraucht, bleibt das Modul wählbar.

### Bewusst nicht im Assistenten

- **Tags, Einzelgewichte, Campingplätze, Wartungsvorlagen:** lohnen sich erst mit Erfahrung in der App.
- **Körpergewicht:** optional in den Einstellungen. Als Frage beim ersten Kontakt zu persönlich.
- **Benachrichtigungen, Installation als App:** gelten je Gerät. Besser später auf „Heute“ anbieten.
- **Integrationen, Datensicherung:** nur für wenige Inhaber relevant.

## 4. Wer sieht was

| Rolle | Verhalten |
|---|---|
| Inhaber | Alle Schritte |
| Admin | Alle außer „Funktionen“. „Heimatadresse“ nur, wenn der Inhaber Google schon eingeschaltet hat, dann ohne Schalter |
| Mitglied | Kein Assistent. „Heute“ bietet nur die eigene Heimatadresse an, und nur bei eingeschaltetem Google |
| Bestandsteams | Kein Assistent, gelten als erledigt |

Hat jemand schon eine Heimatadresse, etwa aus einem anderen Team, ist sie im Schritt eingetragen. Er bleibt trotzdem offen,
bis Google im neuen Team eingeschaltet ist: Ohne diese Zustimmung gibt es keine Strecken.

## 5. Gestaltung

- **Eigene Vollbildseite** `/einrichtung` ohne App-Menü, wie Login und Einladung. In `docs/DESIGN.md` als Ausnahme eintragen.
- **Ein Stellplatz wächst mit.** Nach jedem Schritt kommt etwas dazu: Wohnwagen, Stühle, Auto, Markise, Wegweiser, Nachbarzelt,
  Lagerfeuer. Der Tag läuft dabei vom Morgen bis in die Nacht. Reine SVG-Zeichnung ohne Fremddienst und Bilddateien.
- **PC:** Szene mit Frage links, Eingaben rechts. **Smartphone:** Szene oben, Eingaben darunter, Knöpfe unten.
- **Fortschritt:** vier grüne Abschnitte für Pflicht, vier kurze orange für Extras.
- Schrift, Farben und Auswahlzustände stammen aus der App. Bei „Bewegung reduzieren“ entfallen die Übergänge.

## 6. Technische Umsetzung

- **Stand:** `app_einstellungen`, Schlüssel `onboarding.stand` (`{ reiseart, schritt, angelegt, gewichteGeschaetzt[],
  funktionenGewaehlt, ausgeblendet{} }`). Keine Migration nötig.
- **Einstieg:** `onboarding_offen` aus `/api/auth/me` leitet auf `/einrichtung`, ersetzt also `OnboardingDialog`. „Später
  weitermachen“ gilt für die Sitzung, solange steht auf „Heute“ der Eintrag „Einrichtung fortsetzen“.
- **API:** `GET /api/onboarding` für den Stand. `POST` mit `reiseart`, `personen` und `fahrzeuge`, je Schritt ein
  D1-Batch statt vieler Einzelaufrufe. `importieren` bekommt `bereiche`, `transportId` und `immerDabei`.
- **Sperren:** `GET /api/onboarding` liefert die wählbaren Module und daraus die gültigen Schritte. Der Server entscheidet, nicht der
  Client: `GET /api/module` dürfen Admins nicht lesen. `PUT /api/module` lehnt gesperrte Module und nicht
  eingerichtete Module ab.
- **Zurückgehen:** Personen und Fahrzeuge werden über ihre ID aktualisiert, nicht neu angelegt. Bei anderer Reiseart verschwinden
  nur Fahrzeuge, die der Assistent selbst angelegt hat und die nirgends verwendet werden. Übernommene Ausrüstung lässt sich
  im Assistenten nur ergänzen, nicht durch einen anderen Detailgrad ersetzen.
- **Extras:** `GET /api/onboarding/extras` liefert die gültigen Schritte. Heimatadresse, Einladung und Urlaub speichern über die
  vorhandenen Routen, „Funktionen“ in einem Batch über `POST /api/onboarding/extras`. Erledigt ist ein Extra, sobald die Daten da
  sind (Adresse, offene Einladung oder zweites Konto, Urlaub), egal auf welchem Weg. Ein Überspringen wird deshalb nicht
  gespeichert. Jeder Schritt hat eine Adresse (`/einrichtung?extra=urlaub`).
- **Karte auf „Heute“:** Offene Extras stehen dort, bis sie erledigt oder ausgeblendet sind. Ausblenden gilt je Konto. Die Daten
  kommen mit `GET /api/attention`, ohne eigene Anfrage. Teams ohne `onboarding.stand` (vor dem Assistenten) sehen nichts und
  kosten nur eine Abfrage.
- **Geschätzte Gewichte:** Der Hinweis verschwindet, sobald ein Fahrzeug andere Werte hat, oder mit „Passt so“.
- **Offline:** Der Assistent braucht eine Verbindung und zeigt das an. Keine Outbox.

### Aufteilung

1. **Voraussetzungen:** Lücken 1 bis 5 aus Abschnitt 1. ✓
2. **Grundlagen:** Seite, Szene, Schritte 1 bis 4, Zwischenstand, Wiederaufnahme. ✓
3. **Extras:** vier Schritte, Abschluss, Karte auf „Heute“ samt Erinnerung an geschätzte Gewichte. ✓

Tests: Unit-Tests für Stand und Import, E2E für ein leeres Team (Durchlauf, Abbruch mit Fortsetzen, gesperrte Module, zweites Team mit gleichem
Fahrzeugnamen).

## 7. Entscheidungen (27.12.2026)

| Frage | Entscheidung |
|---|---|
| Starter-Ausrüstung automatisch in jede Packliste? | Ja, abschaltbar in Schritt 4 |
| Module vorauswählen? | Checklisten und Wartung an, der Rest aus |
| Typische Fahrzeuggewichte | Schätzwerte nach Recherche, siehe unten |

### Schätzwerte für Fahrzeuggewichte

| Fahrzeug | Zul. Gesamtgewicht | Leergewicht | Zuladung | Grundlage |
|---|---|---|---|---|
| Auto (Wohnwagen oder Zelt) | 2.100 kg | 1.600 kg | 500 kg | Zwischen Skoda Octavia Combi (1.990/1.480) und VW Passat Variant (2.250/1.673), ADAC-Autokatalog |
| Wohnwagen | 1.500 kg | 1.300 kg | 200 kg | Hobby De Luxe 495 UL (1.500/1.328), Knaus Südwind 500 QDK (1.500/1.276), Dethleffs Camper 530 FSK (1.600/1.385), Händlerdaten |
| Wohnmobil | 3.500 kg | 2.900 kg | 600 kg | Kastenwagen Weinsberg CaraBus 600 MQ (3.500/2.738, Hersteller), leichte Teilintegrierte 2.495 bis 2.778 (promobil, 2016). Aufschlag für Ausstattung und größere Aufbauten ist eine Annahme |

Es sind gerundete Richtwerte aus einzelnen Modellen, kein Marktdurchschnitt. Die echten Werte stehen im Fahrzeugschein.
