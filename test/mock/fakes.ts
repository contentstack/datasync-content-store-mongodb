/**
 * Fakes for the audit fix tests. No MongoDB, no network.
 */
import { merge } from 'lodash'

export interface IFakeDb {
  calls: any[],
  handlers: { [op: string]: (coll: string, args: any[]) => any },
  existing: string[],
  collection: (name: string) => any,
  listCollections: () => any,
}

export const makeDb = (existing: string[] = []): IFakeDb => {
  const db: IFakeDb = {
    calls: [],
    collection: (name) => {
      const run = (op: string, args: any[]) => {
        db.calls.push({ coll: name, op, args })
        const handler = db.handlers[op]

        return handler ? Promise.resolve().then(() => handler(name, args)) : Promise.resolve({ acknowledged: true })
      }

      return {
        createIndex: (...args) => run('createIndex', args),
        deleteMany: (...args) => run('deleteMany', args),
        deleteOne: (...args) => run('deleteOne', args),
        find: (...args) => ({ toArray: () => run('find', args).then((r) => Array.isArray(r) ? r : []) }),
        findOneAndDelete: (...args) => run('findOneAndDelete', args),
        replaceOne: (...args) => run('replaceOne', args),
        updateOne: (...args) => run('updateOne', args),
      }
    },
    existing,
    handlers: {},
    listCollections: () => ({
      toArray: () => Promise.resolve(db.existing.map((name) => ({ name }))),
    }),
  }

  return db
}

export const makeAssetStore = () => {
  const store: any = {
    calls: [] as any[],
    delete: (a) => { store.calls.push(['delete', a]); return Promise.resolve() },
    download: (a) => { store.calls.push(['download', a]); return Promise.resolve(a) },
    unpublish: (a) => { store.calls.push(['unpublish', a]); return Promise.resolve() },
  }

  return store
}

/**
 * Boots the store in a fresh module registry (the store keeps module level singletons).
 * `connect` is replaced so that no MongoClient is ever created.
 */
export const boot = async (db: IFakeDb, userConfig: any = {}, assetStore: any = makeAssetStore()) => {
  let out: any
  let pending: any
  (jest as any).isolateModules(() => {
    (jest as any).doMock('../../src/connection', () => ({
      connect: () => Promise.resolve({ db, client: {} }),
    }))
    const idx = require('../../src/index')
    pending = idx.start(assetStore, merge({ contentStore: { dbName: 'x' } }, userConfig))
    out = { idx, util: require('../../src/util/index') }
  })
  out.mongo = await pending
  out.assetStore = assetStore

  return out
}

/**
 * Asset store that models files on a path like the filesystem store does
 * (`<locale>/<uid>/<filename>`), so two urls with the same filename share one file.
 * Like the real store, unpublish removes by that path and never by `_internal_url`.
 */
export const makePathAssetStore = (caseInsensitive = false) => {
  const raw = (a) => `${a.locale}/${a.uid}/${a.filename || String(a.url).split('/').pop()}`
  // a case insensitive filesystem (macOS, Windows) maps names that differ in case to one file
  const key = (a) => caseInsensitive ? raw(a).toLowerCase() : raw(a)
  const store: any = {
    calls: [] as any[],
    files: new Set<string>(),
    delete: (a) => { store.calls.push(['delete', a]); return Promise.resolve() },
    download: (a) => { store.calls.push(['download', a]); a._internal_url = raw(a); store.files.add(key(a)); return Promise.resolve(a) },
    unpublish: (a) => { store.calls.push(['unpublish', a]); store.files.delete(key(a)); return Promise.resolve() },
  }

  return store
}
