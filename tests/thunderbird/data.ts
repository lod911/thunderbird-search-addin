// Erfundener Bestand für die Prüfungen im echten Thunderbird: Mails mit Anhängen, ein Kontakt,
// ein Termin und eine Aufgabe. Die Daten liegen um «heute», damit Zeiträume stabil bleiben.
import { bytesAttachment, type TestMail, textAttachment } from '../support/mail-source'
import { makeDocx, makeXlsx } from '../support/office'
import { makePdf } from '../support/pdf'
import type { SearchClient } from './search-client'

const DAY = 86_400_000
export const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY)

const latin1 = (text: string): Uint8Array => Uint8Array.from(text, (char) => char.charCodeAt(0))

export const MAILS: { folder: string; mail: TestMail }[] = [
  {
    folder: 'Projekte',
    mail: {
      messageId: 'offerte-1@reisewerk.example',
      subject: 'Offerte Albanien-Reise',
      from: 'Mira Keller <mira.keller@reisewerk.example>',
      date: daysAgo(3),
      body: 'Hallo Ben\n\nIm Anhang die Offerte. Die Fähre nach Durrës ist reserviert, das Budget bleibt bei 2400 Franken.\n\nGruss, Mira',
      attachments: [
        bytesAttachment(
          'Offerte-Albanien.pdf',
          'application/pdf',
          latin1(makePdf([['Mietwagen Tirana Pauschale', 'Gesamtpreis 2400 Franken']])),
        ),
      ],
    },
  },
  {
    folder: 'Projekte',
    mail: {
      messageId: 'offerte-2@example.com',
      subject: 'AW: Offerte Albanien-Reise',
      from: 'Ben Muster <ben.muster@example.com>',
      to: 'Mira Keller <mira.keller@reisewerk.example>',
      date: daysAgo(2),
      body: 'Danke Mira, das passt so. Bitte noch die Sitzplätze bestätigen.',
    },
  },
  {
    folder: 'Archiv',
    mail: {
      messageId: 'protokoll@turnverein.example',
      subject: 'Protokoll Vorstand',
      from: 'Jonas Frei <jonas.frei@turnverein.example>',
      date: daysAgo(40),
      body: 'Anbei das Protokoll und das Budget. Über Albanien haben wir nicht gesprochen.',
      attachments: [
        bytesAttachment(
          'Protokoll.docx',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          makeDocx(['Traktandum 1', 'Hallenbelegung Winter wird neu verteilt']),
        ),
        bytesAttachment(
          'Budget.xlsx',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          makeXlsx([
            ['Posten', 'Betrag'],
            ['Trikotsatz', 1850],
          ]),
        ),
      ],
    },
  },
  {
    folder: 'Archiv',
    mail: {
      messageId: 'rechnung-118@stromwerk.example',
      subject: 'Rechnung 2025-118',
      from: 'Buchhaltung <buchhaltung@stromwerk.example>',
      date: new Date('2025-03-14T09:30:00Z'),
      body: 'Guten Tag\n\nIhre Rechnung für das erste Quartal liegt bei.',
      attachments: [textAttachment('notiz.txt', 'text/plain', 'Zählerstand 48213 abgelesen')],
    },
  },
  {
    folder: 'Trash',
    mail: {
      messageId: 'gewinn@werbung.example',
      subject: 'Gewinnspiel Albanien',
      from: 'Werbung <gewinn@werbung.example>',
      date: daysAgo(1),
      body: 'Sie haben gewonnen.',
    },
  },
]

const stamp = (date: Date): string => `${date.toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`

export const EVENT_START = new Date(Date.now() + 10 * DAY)

const ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'BEGIN:VEVENT',
  'UID:abflug@test',
  'SUMMARY:Abflug Tirana',
  'LOCATION:Flughafen Zürich',
  'DESCRIPTION:Pass und Offerte mitnehmen',
  `DTSTART:${stamp(EVENT_START)}`,
  `DTEND:${stamp(new Date(EVENT_START.getTime() + 2 * 3_600_000))}`,
  'ATTENDEE;CN=Mira Keller:mailto:mira.keller@reisewerk.example',
  'END:VEVENT',
  'BEGIN:VTODO',
  'UID:pass@test',
  'SUMMARY:Pass verlängern',
  'DESCRIPTION:Vor der Reise nach Albanien',
  `DUE:${stamp(new Date(Date.now() + 5 * DAY))}`,
  'END:VTODO',
  'END:VCALENDAR',
].join('\r\n')

const VCARD = [
  'BEGIN:VCARD',
  'VERSION:4.0',
  'FN:Mira Keller',
  'N:Keller;Mira;;;',
  'ORG:Reisewerk AG',
  'EMAIL:mira.keller@reisewerk.example',
  'TEL:+41 44 555 01 02',
  'END:VCARD',
].join('\r\n')

/** Legt den ganzen Bestand an; gibt die Kennung des Kalenders zurück */
export async function addAll(client: SearchClient): Promise<string> {
  for (const { folder, mail } of MAILS) await client.addMail(folder, mail)
  await client.addContact(VCARD)
  const calendarId = await client.createCalendar('Privat')
  await client.addIcs(calendarId, ICS)
  return calendarId
}
