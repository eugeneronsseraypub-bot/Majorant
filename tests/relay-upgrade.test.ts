/** Un appareil déjà connecté garde son lien et sa conversation après la mise à jour. */
import Dexie from 'dexie'
import { expect, it } from 'vitest'

it('range les messages existants dans la conversation générale, sans toucher au lien', async () => {
  const old = new Dexie('majorant-relais')
  old.version(1).stores({ link: 'id' })
  old.version(2).stores({ messages: 'id, createdAt' })
  const link = { id: 'app', url: 'https://relais.test', deviceId: 'd1', cursor: 4, answerCursor: 2, lastSyncAt: null, unseen: [] }
  await old.table('link').add(link)
  const message = { id: 'q1', author: 'moi', text: 'Ancienne question', subject: null, photos: [], createdAt: '2026-12-20T10:00:00.000Z', status: 'repondu', sentAt: null, error: '', unread: false }
  await old.table('messages').add(message)
  old.close()

  const { messagesOf, relayDb } = await import('../src/data/relay-db')
  expect(await relayDb.link.get('app')).toEqual(link)
  expect(await messagesOf('').toArray()).toEqual([{ ...message, thread: '', context: '' }])
  expect(await relayDb.threads.count()).toBe(0)
})
