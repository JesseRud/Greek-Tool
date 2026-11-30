# Greek Study Tool

Werkzeug zum Lesen und Bestimmen altgriechischer Texte – komplett offline, als HTML-Seite.

## Starten

- **Doppelklick auf `Start.bat`**: startet einen kleinen lokalen Server und öffnet http://localhost:8765 im Browser.
- Alternativ `index.html` direkt in Chrome/Edge/Firefox öffnen (funktioniert auch ohne Server).

## Auf dem iPad (Web-App)

1. Den Ordner **`web\`** (entsteht mit `build\make-web.ps1`) bei einem Hoster mit https hochladen, z. B. per Drag & Drop auf https://app.netlify.com/drop (kostenloses Konto).
2. Die erhaltene Adresse auf dem iPad in **Safari** öffnen → **Teilen → Zum Home-Bildschirm**.
3. Die App vom Home-Bildschirm starten → Symbol **⤓** oben rechts → Pakete herunterladen (≈ 190 MB Wörterbuch/Bestimmung, ≈ 130 MB Texte). Danach läuft alles offline.

Im Hochformat erscheint das Detailfenster als Leiste von unten (nach oben wischen = größer, nach unten = schließen), mit Knöpfen für vorheriges/nächstes Wort.

## Funktionen

| Reiter | Inhalt |
|---|---|
| **Bestimmen** | Wort oder ganzen Satz eingeben → Lemma, Bestimmung (Kasus, Numerus, Genus, Tempus, Modus, Diathese …) und Übersetzung. Eingabe mit/ohne Akzente, als Beta-Code (`e)/lusa`) oder Umschrift (`anthropos`). |
| **Wörterbuch** | ~122 000 Lemmata. Blättern nach Buchstaben, Suche nach dem Wortanfang oder nach Bedeutung (deutsch/englisch). Vollständige LSJ-Einträge. |
| **Texte** | 775 griechische Werke, nach Gattung kategorisiert (Epos, Lyrik, Tragödie, Komödie, Geschichte, Philosophie, Rhetorik, …). Klick auf ein Wort öffnet rechts das Fenster mit Bestimmung und Übersetzung. ←/→ springt zum nächsten Wort. |
| **Gemoll** | Scan des Gemoll (1908): Wort suchen (auch ohne Akzente, Beta-Code, Umschrift) → der Eintrag wird als Ausschnitt gezeigt und farbig hinterlegt, Fortsetzungen über Spalten-/Seitenende darunter. „Ganze Seite“, vorige/nächste Seite, Zoom. Unsichere Zuordnung: ganze Seite mit markierter vermuteter Stelle und Alternativen. In jedem Wörterbucheintrag: „Im Gemoll anzeigen“. |
| **Merkliste** | Mit ☆ gemerkte Wörter, exportierbar als Textdatei. |

Bei Texten mit dem Hinweis **„annotiert“** (Perseus-Treebank: Ilias, Odyssee, Hesiod, Aischylos, Sophokles, Teile von Herodot, Thukydides, Platon u. a.) ist jedes Wort von Hand bestimmt – das Tool zeigt dann die **kontextgenaue** Bestimmung. In allen anderen Texten werden alle möglichen Bestimmungen der Wortform aufgelistet.

## Datenquellen (alle offen lizenziert)

- [PerseusDL/treebank_data](https://github.com/PerseusDL/treebank_data) – Ancient Greek Dependency Treebank (CC BY-SA)
- [PerseusDL/canonical-greekLit](https://github.com/PerseusDL/canonical-greekLit) – griechische Texte (CC BY-SA)
- [PerseusDL/lexica](https://github.com/PerseusDL/lexica) – Liddell–Scott–Jones (CC BY-SA)
- Wiktionary (deutsch & englisch) über [kaikki.org](https://kaikki.org) – Bedeutungen und Flexionstabellen (CC BY-SA)
- [OpenGreekAndLatin/First1KGreek](https://github.com/OpenGreekAndLatin/First1KGreek) – weitere ~1 000 Werke (CC BY-SA), Ablage `data\texts2`
- [Gorman Trees](https://github.com/perseids-publications/gorman-trees) – von Hand annotierte Prosa, V. Gorman (CC0)
- [SBLGNT](https://github.com/morphgnt/sblgnt) mit MorphGNT – Neues Testament, vollständig annotiert
- W. Pape, *Handwörterbuch der griechischen Sprache* (3. Aufl. 1914, gemeinfrei) – Text von [Zeno.org](http://www.zeno.org/Pape-1880), als StarDict-Paket von [tovotu.de](https://tovotu.de/blog/520-Kostenlose-Griechisch-und-Lateinwrterbcher-fr-die-Offlinenutzung/)

Deutsche Bedeutungen: ~99 000 Pape-Artikel (davon ~75 000 mit automatisch ermittelter Kurzbedeutung) und ~1 400 Einträge aus dem deutschen Wiktionary; zusätzlich englisch (Wiktionary, LSJ).

## Gemoll (1908) – Scan-Aufbereitung

- Rohdaten (Internet Archive `bub_gb_3Ig_AQAAMAAJ`) in `data\gemoll_raw\` – werden nie verändert.
- `build\build_gemoll.ps1 -Stage pages` – Seitenbilder → `data\gemoll\pages\*.webp` (1400 px, q60)
- `build\build_gemoll.ps1 -Stage index` – Seitenindex per Tesseract → `data\gemoll\seitenindex_auto.csv`
  (die von Hand korrigierte `seitenindex.csv` wird nie überschrieben)
- `build\build_gemoll.ps1 -Stage entries` – Eintragsindex → `data\gemoll\entries.js` (liest immer die aktuelle `seitenindex.csv` und `eintraege_korrekturen.csv`; OCR zwischengespeichert, Neubau ≈ 15 s)
- Prüfansicht Seitenindex: Start.bat starten, dann **http://localhost:8765/gemoll-pruefung.html** – speichert direkt in `data\gemoll\seitenindex.csv` (Sicherung: `seitenindex.bak.csv`)
- Prüfansicht Einträge: **http://localhost:8765/gemoll-eintraege.html** – Lemma ändern, falsche Einträge löschen, fehlende per Klick in den Scan ergänzen; „Speichern & übernehmen“ schreibt `data\gemoll\eintraege_korrekturen.csv` und baut den Index neu. Beide Dateien werden von der Aufbereitung nie überschrieben – Korrekturen sind jederzeit nachträglich möglich.
- Hilfsprogramme in `tools\`: OpenJPEG, libwebp, Tesseract (portabel, mit `grc`)

## Daten neu aufbauen

```
powershell -ExecutionPolicy Bypass -File build\build.ps1
```

Lädt die Quellen nach `raw\` (~1 GB entpackt), kompiliert `build\Builder.cs` mit dem .NET-Compiler von Windows und erzeugt `data\`. Mit `-SkipDownload` werden vorhandene Rohdaten verwendet. Nach dem Aufbau kann der Ordner `raw\` gelöscht werden.
