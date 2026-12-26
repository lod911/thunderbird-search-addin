# Linus-Suche

Ein Add-in für Thunderbird, das alles auf einmal durchsucht: Mails, Anhänge samt ihrem Inhalt (PDF, Word, Excel, Text), Termine, Aufgaben und Kontakte. Die Treffer stehen in einer Liste, sagen, wo sie gefunden wurden, und lassen sich Schritt für Schritt eingrenzen.

Linus-Suche ist ein Schwester-Add-in von [Linus-Mail](https://github.com/lod911/thunderbird-mail-addin), [Linus-Kalender](https://github.com/lod911/thunderbird-calendar-addin) und [Linus-Mail-Viewer](https://github.com/lod911/thunderbird-mail-viewer-addin).

## Stand

Erste Fassung zum Ausprobieren (0.0.1). Braucht Thunderbird 153 oder neuer; geprüft ist es mit Thunderbird 162 unter Linux.

## Installieren

Auf der Seite [Releases](https://github.com/lod911/thunderbird-search-addin/releases) beim neuesten Release die `.xpi` herunterladen und in Thunderbird unter ☰ → *Add-ons und Themes* → ⚙ → *Add-on aus Datei installieren …* wählen. Danach aktualisiert sich Linus-Suche selbst.

Nach der Installation liest Linus-Suche einmal alle Konten ein. Die Kopfzeilen sind nach Sekunden da, Texte und Anhänge folgen im Hintergrund; die Leiste unten zeigt, welches Konto gerade wie weit ist. Gesucht werden kann sofort.

## Bedienung

- **Strg+F** über einem Ordner, dem Kalender, den Aufgaben oder dem Adressbuch öffnet die Suche genau dort. Ein zweites **Strg+F** oder «Überall suchen» weitet auf alles aus. **Strg+Umschalt+F** sucht gleich überall. Beim Lesen einer Mail sucht Strg+F wie gewohnt im Text der Mail.
- Der Knopf **Suchen** in der oberen Leiste (oder **Strg+Umschalt+Leertaste**) öffnet das Schnellfeld: tippen, die besten Treffer erscheinen, Enter öffnet. Strg+Enter zeigt alle Treffer im Such-Tab.
- **Kriterien** stehen im Suchfeld wie in Outlook oder GitHub: `von:mira`, `an:…`, `betreff:…`, `anhang:ja`, `typ:pdf`, `art:termin`, `datum:letzte woche`, `vor:2026`, `ordner:…`, `konto:…`, `firma:…`, `ort:…`, `kennzeichen:ungelesen`, `verschlüsselt:ja`. Ein Menü schlägt Namen und Werte vor. Jedes Kriterium ist zugleich ein Schalter unter dem Suchfeld; wer eines von beidem löscht, löscht beides.
- **Links** stehen die Eigenschaften der Treffer mit Zählern. Ein Haken grenzt ein.
- **Klick** zeigt die Vorschau rechts, **Doppelklick** oder Enter öffnet. Werte im Kopf der Vorschau und markierter Text lassen sich mit einem Klick in die Suche übernehmen, ebenso alles im **Rechtsklick**-Menü «Verfeinern mit».
- Aktionen je Art: Mail öffnen, beantworten, weiterleiten, im Ordner zeigen; Anhang öffnen oder speichern; Aufgabe abhaken; Termin öffnen, im Kalender zeigen, löschen (mit «Rückgängig»); Kontakt im Adressbuch zeigen oder ihm schreiben.
- **Esc** beginnt von vorn; «Rückgängig» holt die Suche zurück. «Zuletzt gesucht» merkt sich die letzten Suchen.
- «unscharf im Text» findet auch Wörter mit Tippfehlern im Fliesstext. In Betreff, Namen und Adressen gilt das immer; ungefähre Treffer stehen getrennt am Schluss.

## Grundsätze

- Alles bleibt auf dem Gerät. Linus-Suche holt nichts aus dem Netz und schickt nichts weg. Das Suchverzeichnis liegt im Profil von Thunderbird.
- Linus-Suche ändert keine Mail. Geändert wird nur, was ausdrücklich angeklickt ist: eine Aufgabe abhaken, einen Termin löschen.
- Verschlüsselte Mails werden nicht entschlüsselt: Von ihnen sind nur die Kopfzeilen zu finden.
- Thunderbirds eigene Suche bleibt unberührt. Ihr Feld in der oberen Leiste lässt sich in den Einstellungen ausblenden.

## Rechte

Thunderbird zeigt bei der Installation, was das Add-in darf. Jedes Recht hat einen Grund:

| Recht | Wozu |
|---|---|
| `accountsRead` | Konten und Ordner kennen, um sie einzulesen und als Kriterium anzubieten. |
| `messagesRead` | Kopfzeilen, Text und Anhänge der Mails lesen, um darin zu suchen. |
| `addressBooks` | Kontakte durchsuchen und Firmen zu Adressen kennen. |
| `compose` | Aus einem Treffer antworten, weiterleiten oder eine neue Mail beginnen. |
| `menus` | Das Menü am Knopf «Suchen». |
| `storage`, `unlimitedStorage` | Einstellungen und das Suchverzeichnis im Profil ablegen, auch bei vielen Mails. |
| `tabs` | Den Such-Tab öffnen und wiederfinden, Mails in einem Tab zeigen. |
| Vollzugriff (Experiment-Code) | Termine und Aufgaben lesen, abhaken und löschen, Strg+F abfangen, Thunderbirds Suchfeld ausblenden, den Kontakt im Adressbuch zeigen. Die Schnittstelle für Add-ins kann das nicht. Thunderbird meldet deshalb «Vollzugriff auf Thunderbird und Ihren Computer». |

## Entwickeln

Node 24, danach `npm install`.

| Befehl | Zweck |
|---|---|
| `npm run lint` | Biome und TypeScript |
| `npm test` | Tests in Node |
| `npm run test:tb` | Prüfungen im lokal installierten Thunderbird mit Wegwerf-Profil; anderes Thunderbird über `THUNDERBIRD_BIN` |
| `npm run pack-xpi` | Baut und packt `artifacts/thunderbird-search-addin-<version>.xpi` |

Zum Ausprobieren: `npm run build`, dann in Thunderbird unter *Add-ons und Themes* → ⚙ → *Add-ons debuggen* → *Temporäres Add-on laden* die Datei `dist/manifest.json` wählen. Wie eine Version erscheint, steht in [docs/release.md](docs/release.md).

## Lizenz

GNU General Public License, Version 3 oder später. Siehe [LICENSE](LICENSE) und [NOTICE](NOTICE). Jede Kopie muss den Urhebervermerk aus `NOTICE` behalten, auch in der Oberfläche.

Copyright (C) 2026 Li.O.
