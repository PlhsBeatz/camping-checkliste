# Design-Standards

Lebendes Dokument für UI-Muster der Camping-Checkliste. **Source of Truth für Look & Feel** sind Tokens in `src/app/globals.css` und Shared Components unter `src/components/`. Cursor-Rules (`.cursor/rules/ui-design.mdc`) verweisen hierher und bleiben kurz.

Bei neuen Screens: bestehende Shells und Komponenten spiegeln, keine Parallel-Layouts erfinden.

---

## Komponenten-Katalog

| Komponente | Pfad | Wann nutzen |
|------------|------|-------------|
| **PageShell** | [`page-shell.tsx`](../src/components/page-shell.tsx) | Neue/überarbeitete App-Seiten mit Hauptnav (Listen, Tools, Hub) |
| **NaechsterUrlaubCard** / **UrlaubTile** / **JahresStreifen** / **ReiseStatistik** | [`components/urlaube/`](../src/components/urlaube/) | Urlaubsliste: laufender/nächster Urlaub groß, weitere als Kachel, vergangene als ein Streifen je Jahr, Statistik in der Randspalte |
| **PageHeader** | [`page-header.tsx`](../src/components/page-header.tsx) | Sticky-Titelzeile innerhalb von `PageShell` (Menu, h1, Actions) |
| **BackLink** | [`back-link.tsx`](../src/components/back-link.tsx) | Zurück auf Detail-/Unterseiten (`labeled` oder `icon`) |
| **ConfigPageLayout** | [`config-page-layout.tsx`](../src/components/config-page-layout.tsx) | Einstellungen & Stammdaten (Auth, Subnav, Mobile-Picker) |
| **ConfigSubnav** / **GroupedNavList** | [`config-subnav.tsx`](../src/components/config-subnav.tsx), [`grouped-nav-list.tsx`](../src/components/grouped-nav-list.tsx) | Settings-Navigation |
| **EinstellungsGruppe** / **EinstellungsZeile** | [`einstellungen/einstellungs-gruppe.tsx`](../src/components/einstellungen/einstellungs-gruppe.tsx) | Einstellungsseiten mit einzelnen Optionen (Vorbild: Darstellung): je Thema eine Karte, je Option eine Zeile – links Bezeichnung und Erklärung, rechts die Bedienung. `breit` für Auswahlen, die am Smartphone unter den Text rutschen; drei feste Möglichkeiten mit [`SegmentAuswahl`](../src/components/einstellungen/segment-auswahl.tsx) |
| **NavigationSidebar** | [`navigation-sidebar.tsx`](../src/components/navigation-sidebar.tsx) | App-Hauptmenü (nur über Shells, nicht manuell duplizieren) |
| **BrandEmptyState** | [`brand-empty-state.tsx`](../src/components/brand-empty-state.tsx) | Seiten-Leerzustand mit Illustration |
| **ResponsiveModal** | [`ui/responsive-modal.tsx`](../src/components/ui/responsive-modal.tsx) | Formular-Dialoge (Desktop Dialog / Mobile Drawer) |
| **BereichsDialog** / **BereichsZeile** / **Sprungmarken** | [`bereichs-dialog.tsx`](../src/components/bereichs-dialog.tsx) | Umfangreiche Bearbeiten-Dialoge (Urlaub, Ausrüstung, Campingplatz) – siehe [Bearbeiten in Bereichen](#bearbeiten-in-bereichen) |
| **SegmentZeile** / **AuswahlListe** / **SchalterListe** / **AuswahlChip** / **HakenZeile** | [`auswahl-felder.tsx`](../src/components/auswahl-felder.tsx) | Auswahl in Formularen: kurze Alternativen nebeneinander, Alternativen mit Erklärung untereinander (alle Beschreibungen auf einen Blick), unabhängige Schalter mit Erklärung, Mehrfachauswahl als Chips, einzelner Haken |
| **ListTile** | [`list-tile.tsx`](../src/components/list-tile.tsx) | Entity-Zeilen (`rounded-xl border-subtle …`) |
| **BrandFab** | [`brand-fab.tsx`](../src/components/brand-fab.tsx) | Einzelner Floating Action Button |
| **FabMenuM3** | [`fab-menu-m3.tsx`](../src/components/fab-menu-m3.tsx) | Speed-Dial / Multi-Action-FAB |
| **BulkSelectionBar** / **BulkSelectButton** / **BulkEditField** | [`bulk-selection-bar.tsx`](../src/components/bulk-selection-bar.tsx), [`bulk-select-button.tsx`](../src/components/bulk-select-button.tsx), [`bulk-edit-field.tsx`](../src/components/bulk-edit-field.tsx) | Mehrfachauswahl (Packliste, Ausrüstung): Leiste unten, runder Auswahlknopf, Feld „nur ändern, wenn angehakt“ – siehe [Mehrfachauswahl](#mehrfachauswahl) |
| **BrandSpinner** | [`brand-spinner.tsx`](../src/components/brand-spinner.tsx) | Full-page-Ladeindikator (Druckansichten, Teilen, Betriebsbereich) – **nicht** für Listen und App-Seiten |
| **ListSkeleton** / **CardGridSkeleton** | [`list-skeleton.tsx`](../src/components/list-skeleton.tsx) | Lade-Platzhalter für Entity-Listen (spiegelt `ListTile`, optional `thumb`) bzw. Karten-Raster/Dashboards |
| **SkeletonBereich** | [`list-skeleton.tsx`](../src/components/list-skeleton.tsx) | Rahmen für seitennahe Skeletons (Vorbild: [`UrlaubslisteSkeleton`](../src/components/urlaube/urlaubsliste-skeleton.tsx)): Screenreader-Ansage, eine gemeinsame Animation |
| **CalendarDatePicker** | [`ui/calendar-date-picker.tsx`](../src/components/ui/calendar-date-picker.tsx) | **Standard für jede Datumsauswahl** (Popover Desktop / Dialog Mobile, `minDate`/`maxDate`); kein natives `<input type="date">` |
| **StayDateRangePicker** | [`stay-date-range-picker.tsx`](../src/components/stay-date-range-picker.tsx) | Zeitraum eines Aufenthalts (An-/Abreise) |
| **BrandIconWell** | [`brand-icon-well.tsx`](../src/components/brand-icon-well.tsx) | Dezente Icon-Fläche (`bg-brand-muted`) für Overview-/Einstiege; `ton` orange/rot für Warnung und Fehler |
| **ErfolgsMeldung** / **FeldFehler** | [`erfolgs-meldung.tsx`](../src/components/erfolgs-meldung.tsx), [`ui/feld-fehler.tsx`](../src/components/ui/feld-fehler.tsx) | Bestätigung unten bzw. fehlende Angabe am Feld – siehe [Meldungen](#meldungen) |
| **Aufklappen** | [`aufklappen.tsx`](../src/components/aufklappen.tsx) | Bereich, der auf- und zuklappt; siehe [Bewegung](#bewegung) |
| **EntityThumb** | [`entity-thumb.tsx`](../src/components/entity-thumb.tsx) | Listen-Vorschaubild Ort/Platz (`sm`/`md`); ohne Foto Brand-Well + Icon, kein „Kein Bild“-Text |
| **CardTitle** | [`ui/card.tsx`](../src/components/ui/card.tsx) | Default `text-lg` (nicht mehr `text-2xl`) |
| **TravelTimeline** | [`travel-timeline.tsx`](../src/components/travel-timeline.tsx) | Reiseplan der Urlaubs-Detailseite (Datum · Linie · Inhalt); Daten aus `buildTravelTimeline` (`lib/travel-timeline.ts`) |
| **TripSummaryCard** | [`trip-summary-card.tsx`](../src/components/trip-summary-card.tsx) | Kopf des Reiseplans: Countdown/Reisestand, Eckdaten, wer mitfährt, Packliste/Karte |
| **LegDetailView** | [`leg-detail-view.tsx`](../src/components/leg-detail-view.tsx) | Fahrtabschnitt: Strecke, Fahrzeit, Rastplätze, Export Google Maps/ADAC |
| **StayDetailView** | [`stay-detail-view.tsx`](../src/components/stay-detail-view.tsx) | Station eines Urlaubs mit Tabs Wetter · Buchung · E-Mails (`?auswahl=station:<id>&tab=…`) |
| **HilfeLink** | [`hilfe/hilfe-link.tsx`](../src/components/hilfe/hilfe-link.tsx) | Fragezeichen im Seitenkopf, führt zum passenden Handbuch-Abschnitt. Nicht direkt einbauen: `PageHeader hilfe="…"`, in den Einstellungen über `HILFE_JE_EINSTELLUNG` (`lib/hilfe/ziele.ts`) |
| **BuchungsmailAnsicht** | [`buchungsmail-ansicht.tsx`](../src/components/buchungsmail-ansicht.tsx) | Buchungsmail in der App lesen (Original samt Anhängen, sonst gespeicherter Text). Fremdes HTML nur über `MailHtmlRahmen` + `lib/mail-ansicht.ts` (iframe ohne Skripte), nie direkt in die Seite |
| **BookingStatusBadge** | [`booking-status-badge.tsx`](../src/components/booking-status-badge.tsx) | Buchungsstatus als Pille (Angefragt orange, Gebucht/Bezahlt grün, Storniert rot) |

**Umgestellt auf PageShell/PageHeader:** Heute, Urlaube (+ Detail), Campingplätze (+ Detail), Rastplätze, Pack-Status, Packliste (`bare` + Flex-Header), Ausrüstung (`h-dvh` + Tabellen-Scroll), Tools (Wartung, Verbrauch, Sonnen-Ausrichtung, Checklisten, Vorschläge, Optimierungen + Detail).

**Settings:** `ConfigPageLayout` (Auth, Subnav, Picker) – intern auf `PageShell` gestützt.

---

## Markenfarben / Tokens

Definiert in `src/app/globals.css` (`:root` / `.dark`):

| Token / Klasse | Verwendung |
|----------------|------------|
| `--brand-green` / `.bg-brand` | Primärflächen, Active-Nav |
| `.nav-item-active` | Aktiver Nav-Eintrag (Brand-Fill + weiße Schrift) |
| `.bg-brand-muted` | Dezente Brand-Hintergründe (Icon-Tiles) |
| `.text-brand-heading` | Seiten- und Kartentitel |
| `.border-subtle` | Ruhige Listen-/Kartenränder (Light/Dark) |
| `--brand-orange` | Akzente / besondere Highlights |
| `--destructive` / `text-destructive`, `bg-destructive`, `.bg-destructive-well` | Ziegelrot für Fehler, Löschen, Überladung – Text, Fläche mit weißer Schrift, helles Symbolfeld. Keine `red-*`-Klassen |
| shadcn `primary`, `muted`, `card`, … | Buttons, Formulare (`bg-primary` ≈ Brand-Grün) |

**Nicht:** rohes `rgb(45,79,30)` in neuem Code – `.bg-brand` / `bg-primary` nutzen.  
**Canvas/SVG/Leaflet/Charts:** [`brand-colors.ts`](../src/lib/brand-colors.ts) (`BRAND_GREEN_RGB` / `BRAND_ORANGE_RGB`).  
**Palette:** App-Grün / Orange / Beige ist kanonisch.

---

## Page-Chrome

### App-Seiten (Listen, Tools, Hub)

```tsx
<PageShell containerClassName="space-y-6">
  <PageHeader title="…" subtitle="…" actions={…} />
  {/* Inhalt */}
</PageShell>
```

Soll-Klassen (in `PageHeader` gekapselt):

- Sticky: `sticky top-0 z-20 bg-card shadow` + etablierte Negativ-Margins
- h1: `text-lg sm:text-xl font-bold tracking-tight text-brand-heading truncate`
- Menu-Button: `outline` / `icon`, nur `< lg`

`PageShell` übernimmt Sidebar, `lg:ml-[280px]`, Body-Scroll-Lock, Mindesthöhe `min-h-dvh` (nicht `min-h-screen` – vermeidet Geister-Scroll im Mobile-Browser bei wenig Content). Kein manuelles Kopieren dieses Skeletts.

### Seitenrahmen am PC

`PageShell rahmen` legt den Inhalt in den gemeinsamen Rahmen: Er beginnt 32 px neben der Navigation und ist höchstens 1280 px breit, freier Platz liegt nur rechts. Es gibt bewusst nur diese eine Breite – beim Seitenwechsel bleiben Titel, Aktionen und Kanten stehen. Die Kopfzeile bleibt als Fläche voll breit. Am Smartphone ändert sich nichts.

- **Randspalte:** immer 320 px mit 24 px Abstand, ab `xl` (1280 px Fensterbreite): `xl:grid-cols-[minmax(0,1fr)_320px] gap-6`. Darunter steht sie im normalen Lesefluss; die Reihenfolge im Markup ist die am Smartphone.
- **Landkarten** (Leaflet) sollen am PC kompakt bleiben und nicht mit dem Fenster wachsen (#508).
- **Listenzeilen:** wiederkehrende Angaben (Entfernung, Links, Fälligkeit, Merkmale) stehen ab `lg` in festen Spalten, am Smartphone untereinander.
- **Breiter als der Rahmen** darf nur die Ausrüstungstabelle sein: Element mit `data-rahmenlos`, Filter darüber mit `RAHMEN_BREITE`. Eigene Seitenköpfe nutzen `data-page-header` + `seitenkopfKlassen(true)`.
- **FAB und Dialoge** gehören in `afterContent`. `BrandFab` und `FabMenuM3` stehen im Rahmen automatisch neben dem Inhalt, bei wenig Platz in der Fensterecke. Anlegen läuft auch am PC über den FAB, nicht über einen Button im Seitenkopf.

### Detail-Seiten

Gleicher `PageShell` + `PageHeader`. Zurück über `BackLink` (`visible="always"` neu; Legacy `mdUp` nur bei Migration). Hover: `hover:bg-muted`.

### Einstellungen / Stammdaten

Immer [`ConfigPageLayout`](../src/components/config-page-layout.tsx) (baut intern auf `PageShell` auf; Auth/Subnav/Picker bleiben dort):

- Desktop: `/einstellungen` → `SETTINGS_DEFAULT_HREF` (Darstellung); Subnav in `SETTINGS_NAV_COLUMN_CLASS`
- Mobile Hub: gruppierte Nav; Unterseiten: Picker + Drawer + Zurück
- Stammdaten/System unter `/einstellungen/…` (z. B. `/einstellungen/kategorien`); Alt-URLs redirecten
- **Content-Breite:** Entity-Listen (`ListTile` etc.) nutzen die volle Content-Spalte – kein zusätzliches `max-w-2xl`/`max-w-xl` um die Liste. Kurze Einleitungstexte dürfen `max-w-2xl` haben. Bewusst schmale Formulare (Passwort, einzelne Felder) sind Ausnahmen.
- **FAB:** `FabMenuM3` / `BrandFab` als `afterContent` von `ConfigPageLayout` (liegt außerhalb der Content-Spalte in `PageShell`); Öffnen der Dialoge per Trigger-Props in den Manager (wie Kategorien / Mitreisende)
- **Modal-Formulare:** Kein zusätzliches `overflow-y-auto` um Eingabefelder – schneidet Focus-Ringe ab. Scroll übernimmt `ResponsiveModal`; bei Bedarf Ring-Puffer `p-2 -m-2`.

---

## Ausnahmen (bewusst)

| Bereich | Warum abweichend |
|---------|------------------|
| **Packliste** | `PageShell bare rahmen` + `PageHeader sticky={false}`; `h-dvh`-Scroll, Packprofil als Randspalte (siehe unten) |
| **Ausrüstung** | `PageShell` mit `h-dvh` + internem Tabellen-Scroll |
| **Einrichtungsassistent** (`/einrichtung`) | Kein App-Menü: Vollbild mit gezeichneter Szene (`StellplatzSzene`, eigene Palette, in Hell und Dunkel gleich), ab `lg` links Szene und Frage, rechts die Eingaben. Schritte und Extras nutzen `Rahmen` und `Schritt` aus `einrichtung/rahmen.tsx` |
| **Login / Bootstrap / Einladung / Passwort-vergessen / ~offline** | Kein App-Menü, zentrierte Minimal-Layouts |
| **Druckansichten** (`/packliste/druck`, `/tools/checklisten/druck`) | Kein App-Menü, Optionen + Live-Vorschau, druckfreundlich (`print:`-Varianten); gemeinsame `PrintDocumentView` |
| **Packlisten-Items** | Komplexe States – nicht 1:1 `ListTile` |
| **Canvas/SVG/Icons** | Brand-Farben aus `brand-colors.ts` wo Tailwind nicht greift (Maps, Charts, Icons) |

---

## Navigation

| Ebene | Komponente | Hinweis |
|-------|------------|---------|
| App-Hauptnav | `NavigationSidebar` | Active: `.nav-item-active` |
| Einstellungen-Daten | `settings-navigation.ts` | inkl. `SETTINGS_DEFAULT_HREF` |
| Einstellungen-UI | `ConfigSubnav` → `GroupedNavList` | überall dasselbe Muster |
| Mobile Bereichswechsel | `ConfigMobileSectionPicker` | Drawer mit `GroupedNavList` |

### Grouped Nav

[`GroupedNavList`](../src/components/grouped-nav-list.tsx): Karte pro Gruppe, interne Trenner, Chevron, Active dezent. Breite: `SETTINGS_NAV_COLUMN_CLASS`.

---

## Listen & Karten

| Muster | Wann | Optik |
|--------|------|--------|
| **GroupedNavList** | Settings-Nav | Kartengruppen, interne Trenner |
| **ListTile** | Entity-Zeilen | `rounded-xl border border-subtle shadow-sm px-4 py-3`; volle Content-Breite |
| **EntityThumb** | Vorschaubild in Entity-Zeilen | `sm` 48 / `md` 56; Cover oder `bg-brand-muted` + Icon |
| **ListSkeleton** | Liste lädt | Gleiche Kachelform wie `ListTile` → kein Layout-Sprung; `label` für Screenreader |
| **Card** | Formular-/Feature-Blöcke | `CardTitle` Default `text-lg`; bei Bedarf `text-base` überschreiben |

---

## Medien & visuelle Akzente

Leitlinie: Struktur (Shells, Tokens) bleibt; Grafik nur **zieldienlich** und stilpassend. Keine Deko-Illustrationen auf gefüllten Datenflächen (Empty States bleiben bei `BrandEmptyState`).

### Fotos (Ort / Reise)

Nur wo Cover-Daten schon existieren. URL-Helfer: [`campingplatz-photo-url.ts`](../src/lib/campingplatz-photo-url.ts) (`campingplatzCoverSrc`, `campingplatzListThumbnailSrc`, `firstCampingplatzCoverSrc`, `vacationTileCoverSrc`).

| Fläche | Verhalten |
|--------|-----------|
| **Heute** – Urlaubskachel | Großes Cover vom Haupt-Stay oben in der Kachel, Text darunter (Smartphone: schmal links, Text daneben), nie auf dem Foto. Ohne Cover kein Ersatzstreifen. Cover-Felder im Attention-Feed (`coverFotoId` / `coverGooglePhotoName`). |
| **Urlaub-Liste** | Großes Cover nur beim laufenden/nächsten Urlaub (`NaechsterUrlaubCard`), Text immer daneben bzw. darunter, nie auf dem Foto. **Ohne Cover:** kein Ersatzstreifen – Karte beginnt mit Titel/Daten. Alle anderen Urlaube mit `EntityThumb`. |
| **Listen-Thumbs** | `EntityThumb` in Campingplatz-Liste, Urlaubsliste (geplant und vergangen), `VacationStayCard`. |

**Bewusst nicht:** Cover/Foto-Overlay am Countdown der Urlaubs-**Detail**seite (ausprobiert, verworfen – der Reiseplan-Kopf `TripSummaryCard` bleibt textbasiert mit `BrandIconWell`).

### Urlaubsliste

Reihenfolge: laufender/nächster Urlaub → „Danach“ → „Vergangene Urlaube“; am PC stehen Zahlen zu den vergangenen Urlauben in der Randspalte, sonst ganz unten. Kommende Urlaube haben Vorrang: große Karte und „Danach“ immer in der Hauptspalte. Unterwegs zeigt die große Karte Reisetag statt Countdown, und der Reiseplan wird zur Hauptaktion. Vergangene Urlaube als ein Streifen je Jahr auf gemeinsamer Monatsachse, höchstens ein Jahr offen; mit Campingplatz-Filter (`?campingplatz=`) sind anfangs alle Jahre offen. Kein eigenes Archiv. Bearbeiten und Löschen nur auf der Detailseite.

Die ganze große Karte öffnet die Detailseite (Titel-Link mit `after:absolute after:inset-0`), Buttons liegen mit `z-[2]` darüber. Beim Mouseover wird die Karte `bg-muted`, der Titel nicht unterstrichen; helle Flächen darin (Campingplatz, kommende Reisetage, Fortschrittskreis auf „Heute“) wechseln dann auf die Kartenfarbe (`group-has-[[data-kartenlink]:hover]/…`). Unverarbeitete Buchungsmails stehen als `BuchungsmailHinweis` ganz oben. Links in Listen immer mit `prefetch={false}` – sonst rendert der Worker jede sichtbare Detailseite vor (1102).

### Seitennahe Skeletons

Skeletons laufen nur im Browser und kosten weder Requests noch D1; sie dürfen also das echte Layout nachbilden. Muster: eigene Datei neben den Komponenten der Seite, `SkeletonBereich` als Rahmen, dieselben Umbruch-Klassen und Höhen wie der Inhalt (auch `sm`/`md`/`xl`). Lädt ein Teil später (Foto, Plätze, Packstand), hält ein einzelner `Skeleton` in der Karte den Platz frei. Einfache Listen bleiben bei `ListSkeleton`.

- **Leer-Meldung erst nach dem Laden:** Leerzustände nur zeigen, wenn die Daten da sind (`isLoading` prüfen, nicht nur `length === 0`; `isPending` bliebe offline ohne Cache dauerhaft wahr). `useOfflineApiQuery` liefert vorher `empty`.
- **Öffnen einer Seite:** Suspense-Fallback und Rechteprüfung mit [`SeiteLaedt`](../src/components/seite-laedt.tsx) – Navigation, Titel und dasselbe Skeleton stehen sofort, kein zentrierter Text oder Spinner.
- **Innerhalb einer Karte**, die schon steht: `ZeilenSkeleton`; Unterzeile im Seitenkopf: `KopfzeileSkeleton`.

### Urlaubs-Detail (Reiseplan)

Chronologische Zeitleiste statt Abschnitts-Karte: Abfahrt → Anreise → Platz → Weiterfahrt → … → Heimfahrt → Ankunft. Erledigtes kompakt und gedämpft (ohne `opacity`, wegen Kontrast), „Heute“ orange markiert, nächster Fahrtabschnitt mit Rastplätzen aufgeklappt. Wetter direkt an laufenden/künftigen Plätzen: volle Tagesleiste nur an der laufenden bzw. nächsten Station (`StayWeather variant="compact"`), alle weiteren als eine Zeile (`variant="line"`). Bei laufenden Reisen mit mehr als drei erledigten Einträgen werden diese eingeklappt. Buchung nur lesend; Bearbeiten im `ResponsiveModal` – häufige Felder oben, Rest unter „Weitere Felder“ (mit Zähler der ausgefüllten). Die Station ist über die URL adressierbar (`?auswahl=station:<stayId>&tab=wetter|buchung|emails`).

Ab `lg` (feste Seitenleiste) Liste/Detail: Zeitleiste links, rechts mitlaufend Karte + Detail der Auswahl (Station oder Fahrtabschnitt `?auswahl=abschnitt:<segmentId>` mit `LegDetailView`). Ohne Auswahl die laufende/nächste Station. Auswahl in der Karte hervorgehoben (größerer Pin mit orangem Rand bzw. orange Route), in der Zeitleiste mit Rahmen/Fläche markiert. Die Landkarte hat ab `md` eine feste Höhe (240 px), die große Ansicht öffnet im Dialog. Zurück als Pfeil im Seitenkopf. Unter `lg` öffnen Station und Abschnitt als eigene Ansicht. Keine geschachtelten Scrollleisten: Die Detailspalte scrollt mit der Seite (`useAdaptiveStickyTop`), Wetter-Tage brechen um statt seitlich zu scrollen.

### Pack-Status

Bausteine unter [`components/pack-status/`](../src/components/pack-status/). Je Fahrzeug eine Karte (ab `md` zwei nebeneinander), die **Reserve** ist die größte Zahl: grün, unter 10 % orange, überladen rot – immer auch als Text. Der Balken zeigt die Zusammensetzung, die helle Fläche ist frei. Packfortschritt in der Randspalte; am Smartphone steht er vor den Einträgen ohne Gewicht.

### Heute

Bausteine unter [`components/heute/`](../src/components/heute/). Urlaub und Packliste stehen als zwei gleich große Kacheln über die ganze Rahmenbreite – sie sind der Mittelpunkt der Seite und gehören nicht in die Randspalte. Darunter „Jetzt wichtig“ in der Hauptspalte, Fahrt und Direktlinks in der Randspalte. Ohne Foto beginnt die Urlaubskachel mit dem Titel. Ohne Einträge zeigt die Packlistenkachel einen leeren Kreis mit Hinweis statt einer freien Fläche. Am Smartphone alles untereinander in derselben Reihenfolge; die Kacheln sind dort flach (Foto schmal links, kein Reiseplan-Button – die ganze Kachel öffnet ihn), damit „Jetzt wichtig“ ohne Scrollen beginnt.

In neuen Teams steht vor „Jetzt wichtig“ die `EinrichtungKarte` mit offenen Extras und geschätzten Gewichten, vor Abschluss der Pflichtschritte stattdessen `EinrichtungFortsetzen`; „Alles erledigt“ erscheint dann nicht.

An Reisetagen steht über den Kacheln der Knopf „Ich mache gerade Rast“ (`RastKnopf`). Der automatische Rastplatz-Vorschlag (`ReiseRastPanel`) erscheint je Halt nur einmal und erst, wenn ein passender Ort gefunden ist. Woran ein Vorschlag scheitert, zeigt `RastDiagnose` unter Einstellungen → Standort. Darunter steht das Reiseprotokoll (`ReiseProtokollKarte`): Bewegungsdaten nur lokal in Dexie, nie an den Server, Orte in Heimatnähe werden schon beim Schreiben weggelassen (`lib/reise-protokoll.ts`).

### Campingplatz-Detail

Bausteine unter [`components/campingplatz-detail/`](../src/components/campingplatz-detail/). Hauptspalte: Fotos, Vor- und Nachteile, Platzplan. Randspalte „Lage und Anfahrt“: Landkarte mit fester Höhe (220 px), Adresse, Fahrt, Webseite, ADAC, darunter die Urlaube an diesem Platz. Am Smartphone steht sie direkt nach den Fotos. Fotos: Titelbild groß, höchstens fünf Felder inklusive Video, weitere über „+N“ in der Vollbildansicht. Zurück als Pfeil im Seitenkopf.

### Wartung

Bausteine unter [`components/wartung/`](../src/components/wartung/). Reihenfolge: Filter, „Steht bald an“ als Karten mit „Erledigt“ und „Später erinnern“, „Hat noch Zeit“ als Zeilen in einer Karte (nur Monat und Jahr). „Habt ihr daran schon gedacht?“ und „Zuletzt erledigt“ stehen am PC in der Randspalte, am Smartphone darunter. Vorschläge kommen aus `lib/wartung-vorschlaege.ts` (Texte unter `wartung.vorschlag`): je Fahrzeugart, erkannt am Namen vorhandener Termine; Fahrzeuge ganz ohne Termin zuerst und orange. Filter und offener Termin stehen in der URL (`?transport=`, `?bereich=`, `?termin=`) und wechseln ohne Serveranfrage.

### Hilfe

`/hilfe` und `/hilfe/<kapitel>` zeigen das Handbuch aus `docs/handbuch/` ([Technik](entwicklung.md#hilfe-in-der-app)). Text höchstens `max-w-3xl`, „In diesem Kapitel“ ab `xl` in der Randspalte, darunter zugeklappt über dem Text. Bilder lassen sich antippen und vergrößern; PC- und Smartphone-Bild stehen am Smartphone untereinander.

### Mehrfachauswahl

In Packliste und Ausrüstung gleich; neue Listen nutzen dieselben Bausteine und Regeln:

- **Auswählen:** langer Druck bzw. Menüeintrag „Auswählen“. Danach schaltet die ganze Zeile um, der FAB verschwindet, unten steht die `BulkSelectionBar`. Escape, X oder die Abwahl des letzten Eintrags beendet die Auswahl (`useBulkSelection`).
- **Filter:** Aktionen wirken nur auf sichtbare Einträge. Ausgeblendete bleiben gemerkt und stehen als „· n ausgeblendet“ in der Leiste.
- **Bearbeiten:** je Feld ein `BulkEditField`. Gemeinsame Werte sind vorbelegt, geändert wird nur, was angehakt ist.
- **Löschen:** `BulkPackingDeleteDialog` mit Namen, ab 4 Einträgen mit Haken, ab 10 mit Eintippen der Anzahl, danach die Bestätigung mit „Rückgängig“.
- **Gruppen** (nur Ausrüstung): Knopf in der Kategoriezeile und im Spaltenkopf, bei Teilauswahl mit Strich (`aria-pressed="mixed"`).

### Bearbeiten in Bereichen

Dialoge mit vielen Feldern nutzen den `BereichsDialog` (#572); kleine Formulare bleiben beim `ResponsiveModal`.

- **Übersicht** zeigt je Bereich den aktuellen Wert, ein Tipp öffnet ihn. Ab `md` stehen Übersicht und Bereich nebeneinander, darunter einzeln; Pfeil und Zurück-Taste führen zur Übersicht. Die Zurück-Geste läuft dabei über `CloseWatcher` (`zurueckMoeglich`), damit der Browser keinen Seitenwechsel animiert; Safari kennt das nicht und nutzt weiter den Verlauf. Am Smartphone gleitet der neue Inhalt 200 ms aus seiner Richtung herein (`gleiteHerein`), bei Pfeil, Geste, Zeilen, Sprungmarken und „Fertig“ gleich; Kopf und Leiste stehen still.
- **Sprungmarken** (Ausrüstung, Campingplatz) wechseln am Smartphone direkt zwischen wenigen festen Bereichen. Der Urlaub hat beliebig viele Stationen und deshalb keine; seine Bereiche enden mit „Fertig“.
- **Ein Speichern für alles:** Kein Bereich speichert für sich. Fehlt eine Pflichtangabe, springt der Dialog dorthin.
- **Neu** beginnt am Smartphone im ersten Bereich, Bearbeiten in der Übersicht.
- **Schritt für Schritt anlegen** (Campingplatz): Der Hauptknopf unten heißt „Weiter zu …“ und erst im letzten Bereich „… anlegen“. Jeder Schritt beginnt oben; wechselt der Inhalt innerhalb eines Bereichs, sorgt `ansicht` dafür.
- **Gefundene Werte** (Google, Webseite) stehen gesammelt oben im Bereich als „Bisher“/„Neu gefunden“ und nicht zusätzlich im Formular.
- **Fotos** (`campingplatz-edit/fotos-bereich.tsx`): Kacheln, die letzte ist der gestrichelte Platzhalter „Foto hinzufügen“. Google-Fotos liegen als gleich große Kacheln darunter, ein Tipp übernimmt sie. Hochgeladen und gelöscht wird erst beim Speichern (`usePlatzFotos`).
- **Auswahl mit Symbol:** `AuswahlListe` zeigt mit `icon` statt des Kreises ein Symbol und rechts den Haken; nebeneinander stehende Listen sind gleich hoch.
- **Nächte-Balken** (`NaechteBalken`): Breite nach Nächten, mindestens 44 px je Station, bei vielen Stationen waagerecht scrollbar mit weichem Rand. Lücken gestrichelt mit Warnzeichen.
- **Mengenregel:** Menge, Reserve und Höchstmenge als Schrittzeilen in ganzen Worten („+ 2 Reserve“), dieselben Farben im Balken der Vorschau.

### Meldungen

Was gelingt, steht unten in Markengrün; was Aufmerksamkeit braucht, steht oben als Karte mit Symbolfeld (#582). Keine Pastellfarben, kein `alert()`/`confirm()`.

| Situation | Ort | Baustein |
|---|---|---|
| Eigene Aktion geklappt (auch mit „Rückgängig“) | unten, 5 s | `meldeErfolg(text, { symbol, detail, onUndo })` aus `lib/meldung.ts` |
| … ohne Netz gespeichert | unten, 5 s | `meldeOffline(text)` – dieselbe Meldung mit Wolke |
| Fehler · Warnung · Hinweis oder Ergebnis | oben, 8 s | `toast.error` · `toast.warning` · `toast.info` (sonner), nie `toast.success` |
| Pflichtangabe fehlt | am Feld | `useFeldFehler` + `FeldFehler`: roter Rand, Text, der Dialog springt hin |
| Rückfrage vor dem Löschen | Mitte | `ConfirmDialog` |
| Offline, offene oder abgelehnte Änderungen | unten, solange | `OfflineBanner` |

- **Eine Meldung je Ereignis.** Unten ersetzt die neue die alte. Sie nennt die Sache („Optimierung gelöscht“, nicht „Gelöscht“) und übersteht Seitenwechsel und geschlossene Dialoge.
- **Keine Meldung**, wenn das Ergebnis ohnehin zu sehen ist (Foto erscheint als Kachel). Kopieren bestätigt der Knopf selbst mit Haken (`useKopieren`). Abhaken bekommt nur „Rückgängig“, offline ohne Zusatz.
- **Nichts verdecken:** Was fest am unteren Rand steht, trägt `data-unten-belegt`; die Meldung setzt sich darüber. `data-meldung-rechts` gibt am PC die rechte Kante des Inhalts vor.
- **Aus dem Cache geladen:** `showCacheToast` meldet sich nur, wenn der Server trotz Verbindung nicht antwortet, und höchstens alle fünf Minuten.
- **Wiederkehrende Meldungen oben** bekommen eine feste `id`, damit sie sich ersetzen statt zu stapeln.

### Bewegung

Animationen erklären, was gerade passiert ist, und bleiben kurz: 150–250 ms, nie das Weitertippen blockieren, nichts in Dauerschleife. Keyframes in `tailwind.config.ts`, keine Animationsbibliothek. Bewegung nur über `motion-safe:` bzw. mit `motion-reduce:transition-none`.

- **Haken:** `Haken` zeichnet den Strich (`Checkbox`, Personen-Badges); beim Laden wird nichts animiert.
- **Zeile verschwindet oder kommt zurück:** `EinklappZeile` – erst der Haken, dann klappt die Zeile zusammen. Nur bei geändertem Packstand, nicht bei Profil-, Filter- oder Tabwechsel. `useNachlauf` hält Überschrift und Tab so lange fest.
- **Eintrag fällt aus den Daten** (erledigt, verschoben, quittiert, gelöscht): `useEinklappListe` hält ihn kurz an seiner Stelle; Überschriften und Leerzustand richten sich nach der Rückgabe des Hooks. Der Abstand zwischen den Zeilen gehört in die Zeile (`mb-2`/`pb-2`), nicht in `gap`/`space-y`, sonst springt er am Ende. So in Optimierungen, Heute, Vorschläge und Wartung.
- **Auf- und Zuklappen:** `Aufklappen` (200 ms), Radix-`Collapsible` bringt dieselbe Bewegung mit. Kein `{offen && …}` für sichtbare Bereiche.
- **Grünes Aufleuchten** heißt immer: Ein anderes Gerät hat etwas geändert (`findeFremdeAenderungen`), nie der eigene Tipp. Ein über einen Link geöffneter Eintrag leuchtet orange (`suggestion-focus-flash`).
- **Reserve im Pack-Status:** `ReserveZahl` rollt nach einer Änderung weiter, beim Laden nicht; die Karte leuchtet nur bei Änderungen anderer Geräte.
- **Mehrfachauswahl und FAB-Menü:** Die Leiste gleitet von unten herein, der Auswahlknopf zeichnet den Haken nur beim Auswählen, das Plus dreht sich zum X.
- **Balken:** 250 ms (`Progress`; eigene Balken mit `transition-[width] duration-[250ms]`).
- **Reduzierte Bewegung:** Dialoge und Menüs blenden nur ein und aus, `transition-transform`/`transition-all` sind abgeschaltet (`globals.css`). Eigene `transition-[…]` brauchen weiter `motion-reduce:transition-none`.
- **Richtung:** Inhalte kommen von dort, wo ihr Tab liegt – alte und neue Liste gleiten nebeneinander weiter (`useTabWechsel`), ohne Überblenden, das wirkt wie Flackern; Zahlen rollen beim Abhaken nach oben weiter.
- **Rückgängig-Meldung:** Der Balken zeigt die Restzeit, danach gleitet sie hinaus (`ErfolgsMeldung`).

### Packprofil (Packliste)

Zwei Karten „Packprofil“ und „Ansicht“ (`PackingSettingsCards`): ab `xl` als Randspalte direkt neben der Liste, darunter dieselben Karten in der Schublade von rechts (`PackingSettingsSidebar`). Die Spalte läuft beim Scrollen mit und hat keine eigene Scrollleiste (`useAdaptiveStickyTop` mit `scrollBereich`).

- **„Alle“** ist eine eigene Kachel mit eckigem Symbol und Fortschrittsbalken, Personen sind Zeilen mit rundem Avatar. Der Profil-Knopf im Seitenkopf (unter `xl`) folgt derselben Form: eckig bzw. rund.
- **Auswahl** immer als grüne Fläche mit weißer Schrift und Haken, nie nur über einen Rahmen.
- **Packstand** („12 / 41“) kommt für Balken und Karten aus `packing-list/packstand.ts` – eine Zählweise, dieselben Filter wie die Liste.

### Brand-Akzente (ohne Fotos)

| Muster | Wann |
|--------|------|
| **`BrandIconWell`** | Overview-/Einstiegs-Icons: Heute (Packliste, Urlaub-Fallback, Fahrt, Attention). Kritische Hinweise: `danger`. |
| **`.bg-brand-muted`** | Dezente Icon-/Placeholder-Flächen – nicht als Vollflächen-Banner auf Listen-Karten. |

**Nicht:** satte `bg-brand`-Streifen als Foto-Ersatz auf Entity-Karten; Marketing-Heroes; Empty-State-SVGs auf befüllten Screens.

---

## Texte & Sprache

Neue Texte nur über Übersetzungen (`messages/de.json` + `useTranslations`), Datum/Zahl/Währung nur über `src/lib/i18n/format.ts`. Leitfaden: [i18n.md](i18n.md), Begriffe: [glossar.md](glossar.md).

## Do / Don’t

**Do**

- Neue App-Listen/Tools: `PageShell` + `PageHeader`
- Neue Einstellungen: `ConfigPageLayout` + `SETTINGS_NAV_GROUPS`
- Brand-Utilities / `border-subtle` / `bg-primary`
- Listen-Vorschaubilder: `EntityThumb`; Icon-Einstiege: `BrandIconWell`
- Ladezustand von Listen: `ListSkeleton` (Dashboards: `CardGridSkeleton`), kein Spinner und kein „Wird geladen…“-Text
- Fotos nur bei Ort/Reise mit vorhandenem Cover
- Datumsfelder: `CalendarDatePicker` (optionales Datum mit „Entfernen“-Button)

**Don’t**

- Outer-Flex + Sidebar + Sticky-Header manuell kopieren
- `AppShell` wiederbeleben (entfernt)
- Neues `rgb(45,79,30)` ohne Token/`brand-colors`; abweichende Sticky-`z-*` ohne Grund
- `BrandSpinner` oder „Wird geladen…“-Text als Ladezustand von Listen
- Deko-Illustrationen oder Fake-Media (z. B. grüner Ersatzstreifen) auf Datenflächen ohne Foto
- Cover-Banner am Urlaubs-Detail-Countdown erneut einführen ohne neue Produktentscheidung
- Natives `<input type="date">` (bzw. `type="datetime-local"`) in Formularen und Dialogen
- Textliterale in JSX, `'de-DE'` oder `toLocale…String` in neuem Code (siehe [i18n.md](i18n.md))

---

## Offene Vereinheitlichungen

### Erledigt (Phase 0–4 + optional)

- Komponenten-Katalog und Ausnahmen dokumentiert
- `PageShell` / `PageHeader` / `BackLink` eingeführt und breit adoptiert (inkl. Packliste/Ausrüstung)
- Detail-Zurück: `BackLink` mit `visible="always"`
- `AppShell` entfernt
- `ListTile`, `BrandFab`, `BrandSpinner` eingeführt und adoptiert
- `FabMenuM3` auf `bg-primary`
- `CardTitle`-Default → `text-lg`
- Tailwind-Klassen `rgb(45,79,30)` → Tokens (`bg-primary` / `text-brand-heading` / …)
- `ConfigPageLayout` intern auf `PageShell` (+ `BackLink`)
- Maps/Charts/Progress/Icons: `BRAND_GREEN_RGB` / `BRAND_ORANGE_RGB` aus `brand-colors.ts`
- Stammdaten/System-URLs unter `/einstellungen/…` (Alt-Pfade redirecten)
- Ladezustände: `ListSkeleton`/`CardGridSkeleton` in Campingplätze, Rastplätze, Ausrüstung, Wartung, Verbrauch, Optimierungen, Verbrauch-Medien, Wartungs-Vorlagen
- Visuelle Aufwertung (teilweise): `BrandIconWell`, `EntityThumb`, Heute-Cover, Urlaub-Listen-Cover-Streifen; Detail-Countdown-Foto und Brand-Fallback-Streifen verworfen

### Offen (optional)

1. Weitere Arbitrary-Tailwind-Literale (`text-[rgb(230,…)]` etc.) wo sinnvoll auf Tokens

Neue Einträge hier ergänzen; Erledigtes nach oben verschieben.
