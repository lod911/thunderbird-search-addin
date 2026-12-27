// Rücksicht auf Thunderbird (R4 bis R6): Erkennt das Experiment, dass Thunderbird Mails abholt, und
// was schon auf dem Gerät liegt? Ein Server ist nicht nötig: Die Zustände werden am Konto gesetzt.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll } from './data'
import { KEY, SearchClient } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient

interface Activity {
  busy: string[]
  idleMs: number | null
}

const activity = async (): Promise<Activity> =>
  JSON.parse(
    await client.page<string>(
      `return content.wrappedJSObject.messenger.searchTools.mailActivity()
        .then(Cu.exportFunction((value) => JSON.stringify(value), content));`,
    ),
  )

/** Legt ein Konto an, das sich nie verbindet, und liefert seine Kennung */
const addAccount = (type: 'imap' | 'pop3'): Promise<string> =>
  client.chrome<string>(
    `
    const [type] = arguments;
    const { accounts } = MailServices;
    const server = accounts.createIncomingServer('ben', type + '.example', type);
    server.loginAtStartUp = false;
    server.doBiff = false;
    const account = accounts.createAccount();
    account.addIdentity(accounts.createIdentity());
    account.incomingServer = server;
    return account.key;
    `,
    [type],
  )

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new SearchClient(thunderbird)
  await addAll(client)
  await client.showFolder('Archiv')
  await client.keys(['f'], [KEY.control, KEY.shift])
  await client.waitForSearchTab()
  await client.waitForReady()
})

afterAll(async () => {
  await thunderbird?.stop()
})

describe('Was Thunderbird gerade tut', () => {
  it('ohne Abholen ist kein Konto beschäftigt', async () => {
    const now = await activity()
    expect(now.busy).toEqual([])
    expect(now.idleMs === null || now.idleMs >= 0).toBe(true)
  })

  it('ein POP3-Konto, das abholt, ist beschäftigt, solange es dauert', async () => {
    const key = await addAccount('pop3')
    const setBusy = (isBusy: boolean) =>
      client.chrome(
        `const [key, isBusy] = arguments;
        MailServices.accounts.getAccount(key).incomingServer.serverBusy = isBusy;`,
        [key, isBusy],
      )
    await setBusy(true)
    expect((await activity()).busy).toEqual([key])
    await setBusy(false)
    expect((await activity()).busy).toEqual([])
  })

  it('ein IMAP-Konto, dessen Ordner neue Mails holt, ist beschäftigt', async () => {
    const key = await addAccount('imap')
    const setGetting = (isGetting: boolean) =>
      client.chrome(
        `const [key, isGetting] = arguments;
        const root = MailServices.accounts.getAccount(key).incomingServer.rootFolder;
        root.descendants[0].gettingNewMessages = isGetting;`,
        [key, isGetting],
      )
    await setGetting(true)
    expect((await activity()).busy).toEqual([key])
    await setGetting(false)
    expect((await activity()).busy).toEqual([])
  })
})

describe('Was auf dem Gerät liegt', () => {
  it('Mails in lokalen Ordnern liegen ganz da; eine unbekannte Kennung nicht', async () => {
    const result = await client.page<string>(`
      const { messenger } = content.wrappedJSObject;
      const list = await messenger.messages.query(Cu.cloneInto({ subject: 'Offerte' }, content));
      const ids = Array.from(list.messages, (each) => each.id);
      const local = await messenger.searchTools.localMessages(Cu.cloneInto([...ids, 999999], content));
      return JSON.stringify({ ids, local: Array.from(local) });
    `)
    const { ids, local } = JSON.parse(result) as { ids: number[]; local: number[] }
    expect(ids.length).toBeGreaterThan(0)
    expect(local).toEqual(ids)
  })
})
