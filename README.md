# Schach-Coach

Eine Web-App (PWA) für das iPhone: Sie holt automatisch deine Partien von chess.com (Benutzer **Rmhz70**), analysiert sie mit Stockfish direkt auf dem Handy und macht aus deinen Fehlern Rätsel. Alle Daten bleiben lokal auf dem Gerät. Es gibt keinen Server, kein Konto und keine Kosten.

## Auf das iPhone holen

1. **GitHub Pages einschalten** (einmalig, am Computer oder im Handy-Browser): Repo `schach-coach` → *Settings* → *Pages* → *Build and deployment* → Source: **Deploy from a branch** → Branch **main**, Ordner **/ (root)** → *Save*. Nach ein bis zwei Minuten steht dort die Adresse, etwa `https://<dein-github-name>.github.io/schach-coach/`.
2. Diese Adresse in **Safari** auf dem iPhone öffnen (nicht in einem anderen Browser).
3. Unten auf **Teilen** tippen (Quadrat mit Pfeil) → **Zum Home-Bildschirm** → *Hinzufügen*.
4. Die App über das neue Symbol starten. Beim ersten Start lädt sie deine Partien und beginnt mit der Analyse. Die Engine (1,7 MB) wird dabei fürs Offline-Benutzen gespeichert.

Tipps: Die Analyse läuft nur, solange die App offen und der Bildschirm an ist (iOS pausiert Apps im Hintergrund). Lass das Handy beim ersten Mal ein paar Minuten laden und offen. Danach geht es pro neuer Partie sehr schnell.

## Was die App kann (Version 1)

- **Partien holen:** beim Öffnen werden alle neuen Partien über die öffentliche chess.com-API geladen, getrennt nach **Bullet (1 Min)**, **Blitz 3** und **Blitz 5**. Andere Spielarten werden ignoriert.
- **Analyse im Hintergrund** mit Stockfish 19 (WebAssembly), mit Fortschrittsanzeige oben. Beim allerersten Start werden die neuesten 30 Partien automatisch analysiert. Ältere kannst du per Knopf nachholen. Alle späteren neuen Partien werden automatisch analysiert.
- **Zugbewertung** wie in einer Partie-Auswertung:

  | Symbol | Name | Bedeutet (Verlust an Gewinnchance) |
  |---|---|---|
  | `!!` | Brillant | bester Zug, der Material opfert und trotzdem gut steht |
  | ★ | Bester Zug | der Zug der Engine (oder bis 1 % schlechter) |
  | ✓ | Gut | bis 5 % |
  | `?!` | Ungenauigkeit | bis 10 % |
  | `?` | Fehler | bis 20 % |
  | `??` | Patzer | mehr als 20 % |

  Die „Gewinnchance“ wird aus der Stockfish-Bewertung berechnet (je größer der Vorteil, desto näher an 100 %). **Genauigkeit** pro Partie nach der öffentlich dokumentierten Lichess-Formel: Jeder Zug bekommt aus dem Verlust an Gewinnchance einen Wert (0–100), die Partie ergibt sich aus gewichtetem und harmonischem Mittel (Patzer zählen stärker als bei einem einfachen Durchschnitt). Abgleich mit 23 echten Partien samt chess.com-Genauigkeit: mittlere Abweichung ca. 9,5 Prozentpunkte (die alte Formel lag im Schnitt 19 Punkte zu hoch). Einzelne Partien können trotzdem ±10 Punkte abweichen, denn chess.com rechnet nicht exakt gleich. Ältere Analysen werden beim Start automatisch neu berechnet, ohne die Engine.
- **Robuste Analyse:** Jede fertige Partie wird sofort gespeichert; geprüfte Stellungen werden zwischengespeichert, nichts wird doppelt gerechnet. Bei Hintergrund, Sperrbildschirm oder App-Neustart geht es automatisch weiter. Gearbeitet wird in Paketen zu 10 Partien, dazwischen startet die Engine neu. Oben steht „X von N analysiert“ mit Pause/Fortsetzen (Pause bleibt auch nach Neustart). Bei vollem Speicher oder hängender Engine hält die App an und zeigt einen Hinweis.
- **Layout:** Die Tab-Leiste sitzt ganz unten, nur mit dem Sicherheitsabstand für die Home-Leiste. Unter „Mehr → Über die App“ zeigt eine Zeile „Anzeige“ die gemessenen Werte für die Fehlersuche.
- **Layout (iPhone):** Statusleisten-Stil `black` (undurchsichtig, das Fenster beginnt unter der Statusleiste; `black-translucent` ließ iOS das Fenster um die obere Sicherheitszone zu kurz melden). Tab-Leiste fest am Fensterrand mit `padding-bottom: env(safe-area-inset-bottom)`, ein fester Streifen deckt die obere Sicherheitszone ab. Die Seite lässt sich nicht seitlich verschieben. Unter „Mehr → Layout-Testseite“ stehen gemessene Werte, iOS-Version und Statusleisten-Stil.
- **Brett (Rätsel):** Antippen (Figur, dann Zielfeld) und Ziehen per Finger über Pointer-Events, auch bei gedrehtem Brett.
- **Flüssig bedienen:** Stockfish läuft im Web Worker, Speichern geschieht je Partie in einer Transaktion, die Neu-Klassifizierung in kleinen Häppchen. Solange eine Partie oder ein Rätsel offen ist, ruht die Hintergrund-Analyse („Analyse wartet“); Listen und Zähler werden höchstens alle paar Sekunden aktualisiert.
- **Brillant (an chess.com angelehnt):** bester Zug, Figurenopfer ab Springer (auch eine Figur, die man einfach stehen lässt, oder Qualität), Gewinnchance fällt nicht, danach mindestens ausgeglichen, vorher nicht schon völlig gewonnen.
- **Bewertungs-Logik (geprüft mit Stockfish an konkreten Stellungen, `tests/logic.mjs`):** Der Halbzugzähler wird für die Engine auf 0 gesetzt (sonst bewertet Stockfish lange Partien nach der 50-Züge-Regel als Remis). Brillant nur bei echtem Opfer (Springer oder mehr, Material bleibt über die ganze Variante im Minus), bestem Zug, nicht fallender Gewinnchance, danach klar besser (≥ 60 %) und vorher nicht schon völlig gewonnen (≤ 80 %; Ausnahme Dame/Turm-Opfer mit Matt in höchstens 6). Einziger legaler Zug = „Erzwungen“ (wird nicht bewertet und nicht gezählt). „Verpasster Gewinn“: von ≥ 80 % auf ≤ 60 %. Matt zählt als 100 % / 0 % Gewinnchance. Ältere Analysen werden beim Start neu klassifiziert; Partien mit sehr langen Zügen ohne Schlag/Bauernzug (≥ 40 Halbzüge) werden neu analysiert. Tiefe 12 ist ein Kompromiss für Handy und ~450 Elo; sehr lange Matt-Wege (z. B. Turm-Endspiel) werden als „klar gewonnen“, nicht als Matt erkannt.
- **Brillante Züge erklärt:** Aus den gespeicherten Engine-Daten (ohne KI): welche Figur geopfert wird, was bei Annahme folgt, Bewertung vorher/nachher, abspielbare Variante und der Knopf „Mehr Erklärung von Claude“ (kopiert Stellung, Zug und Variante).
- **Rätsel:** Zeitraum-Filter (7/14/30 Tage/Alle, Standard 14, wird gespeichert) und eine Tagesrunde (einstellbar, Standard 10): zuerst Patzer, dann Fehler, bevorzugt häufige Fehlerarten, keine ähnlichen Stellungen doppelt. Falsch gelöste Rätsel kommen auch im Alter wieder; ältere werden nur ausgeblendet, nie gelöscht. Der rote Zähler zeigt nur die offene Tagesrunde.
- **Partie ansehen:** Brett mit Vor/Zurück (Knöpfe, Pfeiltasten, Wischen), Bewertungsbalken, Bewertungsverlauf (antippen zum Springen), bester Zug als Pfeil, beste Variante zum Abspielen, Zugliste mit Symbolen.
- **Rätsel aus deinen Fehlern:** Aus jedem Fehler oder Patzer, der die Stellung deutlich verschlechtert hat (und bei dem die Partie vorher nicht schon verloren war), wird ein Rätsel:
  - **Angriff:** Du hattest eine starke Chance (Material gewinnen, Matt). Finde den besten Zug.
  - **Verteidigung:** Der Gegner hat etwas gedroht. Das wird mit einem „Gegner am Zug“-Test erkannt. Erkenne die Drohung und wehre sie ab. Ein Hinweis zeigt die Drohung.
  - Gleichwertige Züge zählen auch als richtig (Stockfish prüft die drei besten Züge).
  - **Wiederholung:** Falsch gelöste Rätsel kommen nach 10 Minuten wieder. Wer ein Rätsel dreimal in Folge sauber löst (ohne Hinweis, beim ersten Versuch, nach 1 Tag und 3 Tagen), hat es „sicher gelöst“.
- **Trophäen:** alle deine **brillanten Züge** aus analysierten Partien, neueste zuerst, mit Mini-Brett, Pfeil, Datum, Gegner, Spielart und Zugnummer. Antippen öffnet die Partie genau an dieser Stelle. Neue Trophäen werden beim ersten Anschauen animiert. Optional zeigt ein Schalter auch **„Großartige“ Züge** (bester Zug, nach dem die Stellung deutlich besser bewertet wird, vorher höchstens leicht besser) – das ist eine einfache Faustregel, keine echte „Einzigzug“-Erkennung.
- **Fortschritt:** Elo-Verlauf je Spielart, Häufigkeit der Zugarten (Brillant … Patzer), Fehler nach Spielphase, „Chance verpasst“ gegen „Drohung übersehen“.
- **Eröffnung** (eigener Tab):
  - **Auswertung** – getrennt für Weiß und Schwarz, filterbar nach Bullet / Blitz 3 / Blitz 5. Aus deinen Partien wird ein **Eröffnungsbaum** (die ersten 12 Züge) gebaut: Was spielst du am häufigsten, was antworten deine Gegner? Je Zug: Anzahl Partien, Siege/Remis/Niederlagen, deine Ø-Genauigkeit in der Eröffnung und wo du typischerweise den **ersten Fehler** machst (nur bei analysierten Partien).
  - **Deine häufigsten Probleme** – Stellungen, die oft vorkommen (mindestens 3 Partien) und in denen du schlecht abschneidest oder oft den ersten Fehler machst, jeweils mit „du spielst hier meist X – besser ist Y“. Y kommt von Stockfish (bester Zug plus gleichwertige Alternativen); Züge, die zu London bzw. Caro-Kann passen und leicht zu merken sind, werden bevorzugt, solange sie höchstens 4 Punkte Gewinnchance schlechter sind.
  - **Empfehlung** – im Baum bei jeder Stellung, in der du am Zug bist: „Was soll ich hier spielen?“ mit kurzer deutscher Begründung (Idee, Plan, Falle; für die Hauptlinien eingebaute Texte, sonst automatisch aus dem Zug abgeleitet) und gleichwertigen Alternativen.
  - **Lohnt sich deine Eröffnung?** – Punkteausbeute je System (London, 1.e4, Caro-Kann …) aus deinen Ergebnissen. Schneidet ein anderes System klar besser ab (mindestens 8 Partien, +10 Punkte), wird es als Vorschlag genannt; bei wenigen Partien steht ausdrücklich, dass es Zufall sein kann. Du entscheidest.
  - **Training** – Repertoire für London (Weiß) und Caro-Kann (Schwarz), oder „nur Stockfish“. Es wird automatisch gebaut: eingebautes Buch mit Erklärungen + die häufigsten Gegner-Antworten aus *deinen* Partien (häufigste zuerst) + Stockfish-Empfehlungen für Stellungen außerhalb des Buchs („Mit Stockfish erweitern“, einmalig ca. 1–2 Minuten, wird zwischengespeichert). Übung wie bei Chessable: Das Brett zeigt die Stellung (bei Schwarz gedreht), der Gegner zieht, du spielst deinen Repertoire-Zug – per Tippen oder Ziehen. Neue Linien lernst du mit Pfeil-Hilfe; bei Wiederholungen ohne Hilfe. Falscher Zug → rote Rückmeldung, nach dem zweiten Fehlversuch zeigt die App den Zug mit Erklärung; die Linie kommt nach 10 Minuten wieder. Fehlerfrei gespielte Linien kommen nach 1 Tag, 3 Tagen, 7 Tagen; nach 3 Wiederholungen in Folge gilt eine Linie als **sicher** (Status neu / gelernt / sicher). **Tagesrunde:** standardmäßig 10 Linien (einstellbar): zuerst falsch gespielte, dann fällige, dann neue.
  - **Technik:** Pro Partie wird einmal ein kleiner Datensatz gespeichert (Store `openings`: erste 24 Halbzüge, Ergebnis, Genauigkeit); nur neue oder neu analysierte Partien werden nachgerechnet, der Baum entsteht daraus in Millisekunden (1000 Partien ≈ 2 ms). Stockfish läuft nur im Worker; solange gerechnet oder geübt wird, wartet die Hintergrund-Analyse. Alles funktioniert offline.
  - **Ehrlich:** Der Gegner im Training folgt der gespeicherten Linie (nicht zufällig); die Häufigkeit entscheidet, *welche* Linien zuerst drankommen. Die Erklärungstexte für Züge außerhalb des Buchs sind einfache Faustregeln, keine echte Planung. Das eingebaute Buch deckt die gängigen Linien ab (London gegen …d5/…Sf6/…c5/…e6/…Lf5, Caro-Kann Vorstoß/Klassisch/Abtausch/Panov/Zwei Springer/Fantasy), nicht jede Nebenvariante.
- **„Stellung an Claude schicken“:** kopiert Stellung (FEN), Züge und die Stockfish-Bewertung als Text. Den fügst du in einen Claude-Chat ein und stellst deine Frage. In der App ist keine KI eingebaut, deshalb entstehen keine Kosten.

## Datenschutz

Alles liegt in der lokalen Datenbank (IndexedDB) deines Geräts. Die App ruft nur die öffentlichen Partien von `api.chess.com` ab. Nichts wird hochgeladen. Unter *Mehr* kannst du alles löschen.

## Geplant (noch nicht gebaut)

- **Gegen einen Bot spielen** mit einstellbarer Stärke, auch Endspiele und Stellungen aus deinen eigenen Partien.
- **Offline-Taktik** mit Rätseln aus der freien Lichess-Rätseldatenbank.
- **KI-Coach**, der Stellungen in normalen Worten erklärt.

## Für Entwickler

Reines HTML/CSS/JavaScript (ES-Module), **kein Build-Schritt**. Zum Ausprobieren genügt ein statischer Server, z. B. `npx http-server -c-1 .` (Service Worker und Zwischenablage brauchen `localhost` oder HTTPS).

```
index.html, manifest.webmanifest, sw.js   App-Hülle, Offline-Cache
css/app.css                               Design
js/app.js                                 Start, Tabs, Statusleiste
js/chesscom.js                            chess.com-API, Partien normalisieren
js/analysis.js                            Gewinnchance, Zugbewertung, Rätsel (ohne Browser testbar)
js/engine.js, js/queue.js                 Stockfish im Worker, Hintergrund-Warteschlange
js/board.js                               Brett mit Animationen
js/views/*                                Partien, Partie, Rätsel, Eröffnung, Trophäen, Fortschritt, Einstellungen
js/openings/*                             Eröffnungsbaum, Buch (London/Caro-Kann), Empfehlung, Repertoire, Datensätze
js/share.js                               „An Claude schicken“
vendor/                                   Stockfish.js 19 (lite, single-thread), chess.js, Figuren
tests/                                    Tests (siehe unten)
```

Tests (Node 20+, Playwright für die Browser-Tests):

```bash
node tests/unit.mjs                 # Logik der Zugbewertung
node tests/analyze-game.mjs <datei.json> 0 12   # echte Partie mit echter Engine
node tests/openings.mjs             # Eröffnungsbaum, Empfehlung, Repertoire (echte Engine)
node tests/openings-ui.mjs          # Eröffnung im Browser: WebKit, iPhone 15 Pro, Touch
node tests/e2e.mjs                  # alles im Browser (iPhone-Größe), tippt alle Knöpfe an
node tests/offline.mjs              # Offline-Start per Service Worker
```

Die Browser-Tests brauchen einen laufenden Server auf Port 8123 und eine Testdatei mit chess.com-Partien (`SCRATCH`/`fixture.json`, siehe `tests/e2e-lib.mjs`).

Nach Änderungen an Dateien der App in `sw.js` die Zahl `VERSION` erhöhen, damit sich der Offline-Cache auf den Geräten erneuert.

## Lizenzen und Quellen

- **Stockfish.js 19** (Nathan Rugg, auf Basis von Stockfish): GPL-3.0, siehe `vendor/LICENSE-stockfish-GPL3.txt`. Weil die App die Engine enthält, steht auch dieses Projekt unter der **GPL-3.0** (Datei `LICENSE`). Der Quelltext ist dieses Repository.
- **chess.js** (Jeff Hlywa): BSD-2-Clause, siehe `vendor/LICENSE-chessjs-BSD2.txt`.
- **Figuren „cburnett“** von Colin M. Burnett (über Lichess): GPL-2.0+.
- Partiedaten: öffentliche API von chess.com. Die App ist ein eigenständiges Projekt und hat keine Verbindung zu chess.com. Es werden keine Logos oder Marken übernommen.

## Feinschliff (v13)

- **Töne:** Zug, Schlag, Schach, Rochade, Rätsel richtig/falsch. Sie werden live mit der Web-Audio-API erzeugt – es gibt keine Audiodateien, also auch keine fremden Lizenzen. An/Aus unter „Mehr“ (Standard: an).
- **Design-System:** Abstände (4/8/12/16/24), Radien (12/16/20), Schriftgrößen und Farben als CSS-Variablen in `css/app.css`; alle Icons im gleichen Strichstil (`js/icons.js`).
- **Übergänge:** Seiten schieben von rechts herein und wieder hinaus, Tasten reagieren sofort, Skeletons statt leerer Flächen, lange Listen mit `content-visibility`.
- **Partie-Review:** große Brett-Ansicht, kurze Sprechblase („Mehr“ für Details), Zug-Streifen, große Vor/Zurück-Tasten unten.
- Vorher/Nachher-Bilder: `docs/polish/`. Neu erzeugen: `node tests/polish-shots.mjs nachher`.
- Geht als Web-App nicht: Vibration/Haptik auf dem iPhone, Ton trotz Stummschalter, native Wisch-Zurück-Geste.

## Eröffnungstraining: Ablauf (v16)

- **Neue Linie:** erst „Linie ansehen“ (antippen = nächster Zug, je ein kurzer Satz), dann „Jetzt du!“ ohne Hilfe.
- **Üben:** nie ein automatischer Pfeil. „Hinweis“ 1× = Figur leuchtet, 2× (oder „Zug zeigen“) = Pfeil. Falscher Zug: rotes Feld, Figur springt zurück, nochmal versuchen; nach 2 Fehlversuchen wird der richtige Zug mit Erklärung gezeigt. Mit Hilfe oder Fehlern zählt die Linie als nicht gekonnt und kommt in ca. 10 Minuten wieder.

## Ruckel-Messung

- `js/perf.js` misst Aufgaben über 50 ms (Long-Task-API; Safari kennt sie nicht, dort ein Herzschlag-Timer) und ordnet ihnen Ursache, Ort und Auslöser zu. Anzeige: Mehr → Layout-Testseite → „Lange Aufgaben“ (letzte 20).
- `node tests/perf.mjs` (WebKit) bzw. `BROWSER=chromium CPU=6 LIMIT=300 node tests/perf.mjs` (gedrosselte CPU) misst Partie-Durchklicken und Training und gibt die langen Aufgaben aus.
