# Version veröffentlichen

Ein Tag `v<version>` startet `.github/workflows/release.yml`: zuerst die ganze CI, danach entsteht auf der Seite [Releases](https://github.com/lod911/thunderbird-search-addin/releases) ein Release mit zwei Dateien: der `.xpi` und `updates.json`. Die `.xpi` liegen nur dort. Thunderbird im Alltagsprofil holt sich die neue Version danach automatisch.

## Ablauf

1. Version setzen (nur Zahlen, z. B. `0.1.0`; Thunderbird kennt keine Zusätze wie `-beta`):
   ```
   npm run set-version -- 0.1.0
   ```
   Dazu in `src/changelog.json` zuoberst einen Eintrag mit Version, Datum des Releases und Neuerungen schreiben. Er wird zur Notiz des Release; ohne ihn schlägt `npm test` fehl.
2. `npm run lint`, `npm test` und `npm run test:browser` lokal laufen lassen, dann committen und pushen. Die CI läuft erst beim Tag.
3. Tag setzen und pushen:
   ```
   git tag v0.1.0
   git push origin v0.1.0
   ```
4. Unter *Actions → Release* den Lauf abwarten. Passt die Version im Manifest nicht zum Tag, bricht er ab, bevor etwas veröffentlicht wird.

## Erste Installation im Alltagsprofil

1. Auf der Seite [Releases](https://github.com/lod911/thunderbird-search-addin/releases) beim neuesten Release die `.xpi` herunterladen.
2. Thunderbird: ☰ → *Add-ons und Themes* → ⚙ → **Add-on aus Datei installieren …**
3. Unter ⚙ prüfen, dass **Add-ons automatisch aktualisieren** aktiv ist.

Ab dann aktualisiert sich das Add-in selbst. Sofort nachsehen: ⚙ → *Nach Updates suchen*.

## Wie das Update die Dateien findet

`update_url` im Manifest zeigt auf `…/releases/latest/download/updates.json`. GitHub leitet von dort auf die Datei des neuesten Release weiter. `updates.json` nennt die Adresse und die Prüfsumme der `.xpi`. Diese Adresse steckt fest in jeder installierten Version; sie zu ändern, bräuchte eine Übergangsversion.

Ein Release, das als Entwurf oder Vorabversion markiert ist, zählt für das Update nicht.

## Gut zu wissen

- Linus-Suche liest über Experiment-Code den Kalender und fängt Strg+F ab. Thunderbird verlangt dafür bei der Installation den uneingeschränkten Zugriff.
- Verlangt eine Version **neue Rechte** (`permissions` im Manifest), fragt Thunderbird beim Update nicht nach: Ein Add-in mit Experiment-Code hat schon vollen Zugriff. Neue Rechte gehören darum mit ihrem Grund in den Change-Log und ins README.
- Zugang der CI: das `GITHUB_TOKEN` des Laufs mit `contents: write`, nur im Job, der das Release anlegt. Ein eigener Schlüssel ist nicht nötig.
