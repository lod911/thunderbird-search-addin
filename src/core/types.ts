/** Die fünf Arten von Einträgen, die Linus-Suche kennt */
export type Art = 'mail' | 'termin' | 'aufgabe' | 'kontakt' | 'anhang'

export const ARTEN: Art[] = ['mail', 'termin', 'aufgabe', 'kontakt', 'anhang']

export const ART_NAME: Record<Art, string> = {
  mail: 'Mails',
  termin: 'Termine',
  aufgabe: 'Aufgaben',
  kontakt: 'Kontakte',
  anhang: 'Anhänge',
}

export const ART_EINZAHL: Record<Art, string> = {
  mail: 'Mail',
  termin: 'Termin',
  aufgabe: 'Aufgabe',
  kontakt: 'Kontakt',
  anhang: 'Anhang',
}

export interface DocFile {
  /** Dateiname */
  n: string
  /** Grösse in Bytes */
  size: number
  /** Teil der Mail, etwa «1.2» */
  part: string
  type: string
}

/** Woher ein Eintrag stammt; damit findet das Add-in ihn in Thunderbird wieder */
export interface DocRef {
  /** Mail und Anhang: Ordner (accountId:/pfad) und Message-ID */
  folderId?: string
  headerMessageId?: string
  /** Anhang: Teil der Mail */
  part?: string
  /** Termin und Aufgabe */
  calendarId?: string
  itemId?: string
  /** Kontakt */
  bookId?: string
  contactId?: string
}

/**
 * Ein Eintrag im Suchverzeichnis. Der Fliesstext von Mails und Anhängen liegt getrennt
 * (siehe `texts` im Speicher), damit die Kopfdaten schnell geladen sind.
 */
export interface Doc {
  /** Eindeutig und stabil über Neustarts */
  key: string
  art: Art
  /** Betreff, Titel, Name oder Dateiname */
  titel: string
  /** Wer: Absender, Organisator, bei Kontakten die Firma */
  wer: string
  /** Adresse des Absenders oder Organisators */
  vonAdr: string
  /** Empfänger, Teilnehmer oder Adressen des Kontakts, je «Name <Adresse>» */
  an: string[]
  /** Millisekunden; 0 = ohne Datum */
  datum: number
  ende?: number
  konto?: string
  /** Ordnerpfad oder Adressbuch */
  ordner?: string
  kalender?: string
  ort?: string
  status?: 'offen' | 'erledigt'
  /** Schlagwörter und Kategorien, dazu «Stern» und «Ungelesen» */
  tags: string[]
  /** Firmen der Beteiligten: Name aus dem Adressbuch oder die Domain */
  firma: string[]
  dateien?: DocFile[]
  anh: boolean
  /** Grösse in Bytes */
  size: number
  verschl?: boolean
  sign?: boolean
  /** Konversation */
  faden?: string
  /** Liegt in Spam oder Papierkorb */
  junk?: boolean
  /** Mail und Anhang: Der Fliesstext steht im Verzeichnis */
  textDa?: boolean
  /** Anhang: enthält lesbaren Text */
  lesbar?: boolean
  /** Anhang: Schlüssel und Betreff der Mail */
  mail?: string
  mailTitel?: string
  /** Kurzer Text von Terminen, Aufgaben und Kontakten; der Text von Mails liegt getrennt */
  text?: string
  ref: DocRef
}
