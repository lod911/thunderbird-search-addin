# Linus-Suche

Ein Add-in für Thunderbird, das alles auf einmal durchsucht: Mails, Anhänge samt ihrem Inhalt (PDF, Word, Excel, Text), Termine, Aufgaben und Kontakte. Die Treffer stehen in einer Liste, sagen, wo sie gefunden wurden, und lassen sich Schritt für Schritt eingrenzen.

Linus-Suche ist ein Schwester-Add-in von [Linus-Mail](https://github.com/lod911/thunderbird-mail-addin), [Linus-Kalender](https://github.com/lod911/thunderbird-calendar-addin) und [Linus-Mail-Viewer](https://github.com/lod911/thunderbird-mail-viewer-addin).

## Stand

Fassung zum Ausprobieren. Braucht Thunderbird 153 oder neuer; geprüft ist es mit Thunderbird 162 unter Linux.

## Installieren

Auf der Seite [Releases](https://github.com/lod911/thunderbird-search-addin/releases) beim neuesten Release die `.xpi` herunterladen und in Thunderbird unter ☰ → *Add-ons und Themes* → ⚙ → *Add-on aus Datei installieren …* wählen. Danach aktualisiert sich Linus-Suche selbst.

Nach der Installation liest Linus-Suche einmal alle Konten ein. Die Kopfzeilen sind nach Sekunden da, Texte und Anhänge folgen im Hintergrund; die Leiste unten zeigt, welches Konto gerade wie weit ist. Ein Klick darauf zeigt den Stand je Konto und ein Protokoll, auch mit dem, was sich nicht lesen liess. Gesucht werden kann sofort.

## Bedienung

- **Strg+F** über einem Ordner, dem Kalender, den Aufgaben oder dem Adressbuch öffnet die Suche genau dort. Ein zweites **Strg+F** oder «Überall suchen» weitet auf alles aus. **Strg+Umschalt+F** sucht gleich überall. Ist der Such-Tab schon offen, lässt Strg+Umschalt+F deine Eingabe stehen; Strg+F ersetzt sie durch den neuen Ort (umstellbar in den Einstellungen). Der Cursor steht danach am Ende des Suchfelds. Beim Lesen einer Mail sucht Strg+F wie gewohnt im Text der Mail. Zeigt Linus-Mail-Viewer gerade einen Anhang, gehören die Tasten ihm.
- In der oberen Leiste von Thunderbird stehen die Knöpfe **Direkt Suche** und **Suche**. Beide sind Elemente von Thunderbirds «Anpassen …»: je Bereich wählbar und frei anzuordnen.
- **Direkt Suche** (Knopf oder **Strg+Umschalt+Leertaste**) öffnet ein kleines Fenster und sucht dort, wo du gerade bist: «Direkt Suche in Mail», «… in Linus-Kalender», «… in Linus-Aufgaben», «… in Adressbuch». Tippen, die besten Treffer erscheinen. **Enter** zeigt den Treffer an seinem Ort, ohne ihn zu öffnen: Die Mail wird in ihrem Ordner gewählt, wie nach einem Klick. **Umschalt+Enter** öffnet. Strg+Enter zeigt alle Treffer im Such-Tab.
- **Kriterien** stehen im Suchfeld wie in Outlook oder GitHub: `von:mira`, `an:…`, `betreff:…`, `anhang:ja`, `typ:pdf`, `art:termin`, `datum:letzte woche`, `vor:2026`, `ordner:…`, `konto:…`, `firma:…`, `ort:…`, `kennzeichen:ungelesen`, `verschlüsselt:ja`. Ein Menü schlägt Namen und Werte vor; **Strg+Leertaste** zeigt alle Kriterien und «Enger suchen» auf einmal. Jedes Kriterium ist zugleich ein Schalter unter dem Suchfeld; wer eines von beidem löscht, löscht beides.
- **Umschalt+Klick** auf einen Schalter schaltet das Kriterium aus, ohne es zu löschen: Es bleibt durchgestrichen stehen und zählt nicht mehr. Im Suchfeld steht es dann mit `#` davor (`#von:mira`). Ein weiterer Umschalt+Klick schaltet es wieder ein.
- **«nicht»** oder «not» vor einem Stück der Eingabe schliesst es aus (`nicht von:mira`). Am Schalter geht dasselbe mit seinem Knopf oder **Strg+Klick**; er steht dann rot mit «nicht» davor.
- **Links** stehen die Eigenschaften der Treffer mit Zählern. Ein Haken grenzt ein.
- Die **Trefferliste** ist eine Tabelle: Spalten lassen sich sortieren (mit Umschalt+Klick über mehrere), ausblenden, umstellen, je Spalte filtern und zum Gruppieren verwenden; Gruppen lassen sich einzeln oder alle auf einmal zuklappen.
- **Klick** zeigt die Vorschau rechts, **Doppelklick** oder Enter öffnet. Mails erscheinen formatiert, ohne etwas aus dem Netz zu laden; die gesuchten Wörter sind farbig hinterlegt. Ein **Doppelklick auf einen Anhang** zeigt ihn im Overlay von Linus-Mail-Viewer, wenn der installiert ist. Werte im Kopf der Vorschau und markierter Text lassen sich mit einem Klick in die Suche übernehmen, ebenso alles im **Rechtsklick**-Menü «Verfeinern mit».
- **Strg+Umschalt+P** im Such-Tab öffnet das Befehlsmenü mit den Befehlen aller installierten Linus-Add-ins. Ohne Suchwort steht es in Gruppen: zuerst «Zuletzt verwendet» (höchstens fünf, auch Befehle der anderen Linus-Add-ins), dann die von Linus-Suche, dann die anderen Add-ins nach ihrem Namen; in jeder Gruppe nach dem Alphabet. Beim Tippen steht der beste Treffer zuoberst und ist gewählt: Enter führt ihn aus. Bei leerem Suchfeld wählen die Pfeiltasten; ohne Wahl tut Enter nichts. Ein Klick führt direkt aus. Die Quick Actions von Linus-Mail stehen als «Quick Action: Name» bei dessen Befehlen; ist im Fenster keine Mail markiert, wie im Such-Tab, sind sie grau und nennen den Grund. Die **Einstellungen** (Knopf oben rechts) zeigen ebenfalls die aller Linus-Add-ins: links eine Seitenleiste mit je einer Gruppe pro Add-in, die sich einklappen lässt. Jede Gruppe endet mit dem Eintrag «Über»; darin stehen die Laschen «Über», «Change-Log» und «3rd-Party Libraries». Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet denselben Dialog in einem eigenen Tab.
- Aktionen je Art: Mail öffnen, beantworten, weiterleiten, im Ordner zeigen; Anhang öffnen oder speichern; Aufgabe abhaken; Termin öffnen, im Kalender zeigen, löschen (mit «Rückgängig»); Kontakt im Adressbuch zeigen oder ihm schreiben.
- **Esc** beginnt von vorn; «Rückgängig» holt die Suche zurück. «Zuletzt gesucht» merkt sich die letzten Suchen.
- «unscharf im Text» findet auch Wörter mit Tippfehlern im Fliesstext. In Betreff, Namen und Adressen gilt das immer; ungefähre Treffer stehen getrennt am Schluss.

## Grundsätze

- Was du suchst und was gefunden wird, bleibt auf dem Gerät. Das Suchverzeichnis liegt im Profil von Thunderbird. Welche Verbindungen es trotzdem gibt, steht vollständig unter [Verbindungen ins Internet](#verbindungen-ins-internet).
- Linus-Suche nimmt Rücksicht: Holt Thunderbird Mails ab, wartet das Einlesen; arbeitest du, läuft es langsamer. Beides lässt sich in den Einstellungen ändern. Zuerst kommen die Mails, die schon auf dem Gerät liegen.
- Linus-Suche ändert keine Mail. Geändert wird nur, was ausdrücklich angeklickt ist: eine Aufgabe abhaken, einen Termin löschen.
- Verschlüsselte Mails werden nicht entschlüsselt: Von ihnen sind nur die Kopfzeilen zu finden.
- Die Vorschau einer Mail führt keine Skripte aus und lädt keine Bilder oder Schriften aus dem Netz. Links in der Vorschau sind stumpf.
- Thunderbirds eigene Suche bleibt unberührt. Ihr Suchfeld in der oberen Leiste, der Schnellfilter über der Nachrichtenliste und die Such-Einträge in den Menüs lassen sich in den Einstellungen ausblenden.

## Rechte

Thunderbird zeigt bei der Installation, was das Add-in darf. Jedes Recht hat einen Grund:

| Recht | Wozu |
|---|---|
| `accountsRead` | Konten und Ordner kennen, um sie einzulesen und als Kriterium anzubieten. |
| `messagesRead` | Kopfzeilen, Text und Anhänge der Mails lesen, um darin zu suchen. |
| `addressBooks` | Kontakte durchsuchen und Firmen zu Adressen kennen. |
| `compose` | Aus einem Treffer antworten, weiterleiten oder eine neue Mail beginnen. |
| `storage`, `unlimitedStorage` | Einstellungen und das Suchverzeichnis im Profil ablegen, auch bei vielen Mails. |
| `tabs` | Den Such-Tab öffnen und wiederfinden, Mails in einem Tab zeigen. |
| Vollzugriff (Experiment-Code) | Termine und Aufgaben lesen, abhaken und löschen, Strg+F abfangen, die Knöpfe für die obere Leiste anmelden, Thunderbirds eigene Such-Elemente ausblenden, eine Mail in ihrem Ordner wählen, den Kontakt im Adressbuch zeigen. Dazu für die Rücksicht beim Einlesen: erkennen, ob Thunderbird gerade Mails abholt, welche Mails schon auf dem Gerät liegen und wie lange Maus und Tastatur ruhen (nur die Dauer, nicht, was du tust). Die Schnittstelle für Add-ins kann das nicht. Thunderbird meldet deshalb «Vollzugriff auf Thunderbird und Ihren Computer». |

## Verbindungen ins Internet

Keine Statistik, keine Werbung, kein eigener Server. Das sind alle Verbindungen, die Linus-Suche auslöst:

| Ziel | Wann | Was hinausgeht |
|---|---|---|
| Dein Mailserver | Beim Einlesen und in der Vorschau, wenn Thunderbird den Text oder die Anhänge einer Mail noch nicht heruntergeladen hat. Das Laden erledigt Thunderbird. | Nur die Anfrage nach diesen Mails, nie deine Suchwörter |
| Deine Kalenderserver | Wenn du aus der Suche eine Aufgabe in einem Netzkalender abhakst oder einen Termin löschst. Den Abgleich erledigt Thunderbird. | Der geänderte Eintrag |
| `github.com` (Updates) | Thunderbird sucht regelmässig nach einer neuen Version und lädt sie herunter. Abschalten: *Add-ons und Themes* → Linus-Suche → *Automatische Updates* → *Aus*. | Nur der Abruf von `updates.json` und der `.xpi` |
| `api.github.com` (Change-Log) | Wenn du oder ein anderes Linus-Add-in in den Einstellungen «Über» von Linus-Suche öffnet. | Nur der Abruf der Liste der Versionen, ohne Cookies |
| Eine Webadresse, die du anklickst | Bei jedem Klick auf einen Link unter «Über» öffnet sie sich in deinem Browser. Links in der Vorschau einer Mail sind stumpf. | Was dein Browser sendet |

GitHub sieht bei jedem Abruf wie jede Website deine IP-Adresse und die Kennung von Thunderbird. Angaben aus deinen Mails gehen nicht dorthin.

## Zusammen mit den anderen Linus-Add-ins

Die Linus-Add-ins sprechen über `runtime.sendMessage` miteinander, nur untereinander (`mail-addin@lod911`, `calendar-addin@lod911`, `mail-viewer-addin@lod911`, `search-addin@lod911`). Fremde Add-ins bekommen keine Antwort.

| Frage an Linus-Suche | Antwort |
|---|---|
| `{ type: 'settings' }` | `{ name, sections: [{ id, title, fields }] }`: die Einstellungen, damit jedes Linus-Add-in alle zeigen kann |
| `{ type: 'setSetting', key, value }` | dieselbe Form nach der Änderung, mit `changed` |
| `{ type: 'commands' }` | `{ name, commands: [{ id, title, hint?, keys?, keywords? }] }`: die Befehle für ein gemeinsames Befehlsmenü |
| `{ type: 'runCommand', id }` | `{ ok }`; Befehle: `search`, `quick`, `new-tab`, `settings` |
| `{ type: 'about' }` | `{ name, version, copyright, repository, licenseNote, notice, license, changelog, libraries }`: was unter «Über» steht |

Linus-Suche fragt ihrerseits: die anderen nach ihren Einstellungen, Befehlen und dem, was unter «Über» steht, Linus-Mail mit `{ type: 'quickActions' }` nach den Quick Actions samt Konten und Ordnern und mit `{ type: 'changeQuickActions', change }`, eine davon anzulegen, zu ändern, zu löschen oder zurückzuholen, mit `{ type: 'quickActionCommands', windowId }` nach denen fürs Befehlsmenü und mit `{ type: 'runQuickAction', id, windowId, selection }`, eine auszuführen, Linus-Kalender mit `{ type: 'showItem', calendarId, id, target }`, einen Termin oder eine Aufgabe zu zeigen, und Linus-Mail-Viewer mit `{ type: 'showAttachment', folderId, headerMessageId, partName, name }`, einen Anhang zu zeigen. Antwortet niemand, zeigt Thunderbird den Eintrag selbst.

### Einstellungen und Befehle anmelden

Der Dialog «Einstellungen» (Seitenleiste links, je Linus-Add-in eine einklappbare Gruppe) und die Gespräche oben kommen aus dem gemeinsamen Baustein `src/linus-common`. Das ist ein Abbild; das Original liegt in [Linus-Kalender](https://github.com/lod911/thunderbird-calendar-addin/tree/main/src/linus-common) und wird mit `npm run sync-common` geholt (Linus-Kalender als Nachbarordner). Das Abbild nie von Hand ändern: `scripts/sync-common.test.ts` meldet es.

- **Eine Einstellung** wird in `src/core/settings/describe.ts` angemeldet. Sie erscheint im Dialog von Linus-Suche und in den Dialogen der anderen Linus-Add-ins.
- **Was unter «Über» steht** (Change-Log, Pakete, Vermerk, Lizenz), trägt `src/background/about.ts` zusammen: für den eigenen Dialog und für die Dialoge der anderen Linus-Add-ins. Die Liste der Versionen kommt von GitHub; ohne Netz gilt die eingebaute.
- **Ein Befehl** wird in `src/core/commands/conversation.ts` (`OWN_COMMANDS`) angemeldet. Das Befehlsmenü (Strg+Umschalt+P) zeigt auch die Befehle der anderen Linus-Add-ins; die Reihenfolge ohne Suchwort rechnet der gemeinsame Baustein (`menuGroups`), beim Tippen steht der beste Treffer zuoberst und ist gewählt.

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
