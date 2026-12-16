/**
 * Tests for the 2026-12 audit fixes (C1 to C13). All fakes, no MongoDB, no network.
 */
import { boot, makeAssetStore, makeDb, makePathAssetStore } from './mock/fakes'

const entry = (extra: any = {}) => ({
  _content_type_uid: 'blog', locale: 'en-us', uid: 'e1', title: 'a', ...extra,
})
const asset = (extra: any = {}) => ({
  _content_type_uid: '_assets', locale: 'en-us', uid: 'a1', url: 'https://x/a.png', _version: 2, ...extra,
})
const ops = (db, op) => db.calls.filter((c) => c.op === op)

const runConnect = async (uri: any, options: any) => {
  const out: string[] = []
  const warnings: string[] = []
  const seen: any = {}
  const errSpy = jest.spyOn(process.stderr, 'write').mockImplementation((s: any) => { out.push(String(s)); return true })
  const infoSpy = jest.spyOn(console, 'info').mockImplementation((...a) => { out.push(a.join(' ')) })
  const warnSpy = jest.spyOn(console, 'warn').mockImplementation((...a) => { warnings.push(a.join(' ')) })
  try {
    await new Promise<void>((resolve, reject) => {
      (jest as any).isolateModules(() => {
        (jest as any).doMock('mongodb', () => ({
          MongoClient: class {
            constructor(u, o) { seen.uri = u; seen.options = o }
            public connect() { return Promise.resolve() }
            public db() { return {} }
          },
        }))
        const Debug = require('debug')
        Debug.enable('*')
        const { connect } = require('../src/connection')
        connect({ contentStore: { dbName: 'x', options, uri } }).then(() => resolve()).catch(reject)
      })
    })
  } finally {
    errSpy.mockRestore()
    infoSpy.mockRestore()
    warnSpy.mockRestore()
  }

  return { text: out.join('\n') + '\n' + warnings.join('\n'), warnings, seen }
}

describe('C6 credentials are not printed (R8: never print the URI or options)', () => {
  const secrets = ['LEAKWORD7', 'LEAKWORD8', 'LEAKWORD9', 'TOK123', 'LEAKWORD1', 'LEAKWORD2', 'LEAKWORD3', 'LEAKWORD4', 'LEAKWORD5', 'LEAKWORD6', 'BUFSECRET', 'pfxsecret']
  const uris = [
    'mongodb://appuser:LEAKWORD7@db.example.test:27017/?authSource=admin&tlsCertificateKeyFilePassword=LEAKWORD8',
    'mongodb+srv://appuser:LEAKWORD7@cluster.example.test/?retryWrites=true',
    'mongodb://a.example.test,b.example.test:27018/?authMechanism=MONGODB-AWS&authMechanismProperties=AWS_SESSION_TOKEN:TOK123',
    'mongodb://appuser@db.example.test/',
    'mongodb://u:LEAKWORD1/zz@h.example.test',
    'mongodb://u:LEAKWORD2?x@h.example.test',
    'mongodb://u:LEAKWORD3@h.example.test',
    'mongodb://u:p@LEAKWORD4/zz@h.example.test',
    'mongodb://u:abc@LEAKWORD5?x@h.example.test/db',
    'mongodb://u:LEAKWORD6',
  ]
  uris.forEach((uri) => {
    test('no secret in output for ' + uri.replace(/LEAKWORD7|LEAKWORD8|TOK123/g, 'X'), async () => {
      const { text } = await runConnect(uri, {
        auth: { password: 'LEAKWORD9', username: 'u' },
        connectTimeoutMS: 1,
        key: Buffer.from('BUFSECRET'),
        pfx: 'pfxsecret',
      })
      secrets.forEach((x) => expect(text).not.toContain(x))
      expect(text).not.toContain('mongodb://')
      expect(text).not.toContain('mongodb+srv://')
    })
  })

  test('host names are printed when the URI parses cleanly, nothing when it does not', async () => {
    const good = await runConnect(uris[0], { connectTimeoutMS: 1 })
    expect(good.text).toContain('db.example.test')
    for (const uri of uris.slice(4).filter((u) => u.indexOf('LEAKWORD3') === -1)) {
      const bad = await runConnect(uri, { connectTimeoutMS: 1 })
      expect(bad.text).not.toContain('h.example.test')
    }
  })
})

describe('R4 options driver 7 rejects', () => {
  test('useNewUrlParser and useUnifiedTopology are removed with one warning', async () => {
    const { seen, warnings } = await runConnect('mongodb://db.example.test', {
      connectTimeoutMS: 1, useNewUrlParser: true, useUnifiedTopology: true,
    })
    expect(seen.options.useNewUrlParser).toBeUndefined()
    expect(seen.options.useUnifiedTopology).toBeUndefined()
    expect(seen.options.connectTimeoutMS).toBe(1)
    expect(warnings.length).toBe(1)
    expect(warnings[0]).toContain('useNewUrlParser')
  })

  test('A-F7: dropping sslValidate says certificate validation is on again', async () => {
    const { warnings } = await runConnect('mongodb://db.example.test', { connectTimeoutMS: 1, sslValidate: false })
    expect(warnings.length).toBe(1)
    expect(warnings[0]).toContain('tlsAllowInvalidCertificates')
  })

  test('keepAliveInitialDelay is accepted by driver 7 and kept', async () => {
    const { seen, warnings } = await runConnect('mongodb://db.example.test', { connectTimeoutMS: 1, keepAliveInitialDelay: 5000 })
    expect(seen.options.keepAliveInitialDelay).toBe(5000)
    expect(warnings.length).toBe(0)
  })

  test('no warning when nothing is removed', async () => {
    const { warnings } = await runConnect('mongodb://db.example.test', { connectTimeoutMS: 1 })
    expect(warnings.length).toBe(0)
  })
})

describe('C1 indexes', () => {
  test('start creates the lookup, unique entry key and sort indexes on existing collections', async () => {
    const db = makeDb(['en-us.contents', 'fr-fr.contents', 'unrelated'])
    await boot(db)
    const created = ops(db, 'createIndex')
    expect(created.map((c) => c.coll).sort()).toEqual([
      'en-us.contents', 'en-us.contents', 'en-us.contents', 'fr-fr.contents', 'fr-fr.contents', 'fr-fr.contents',
    ])
    const keys = created.filter((c) => c.coll === 'en-us.contents').map((c) => c.args[0])
    expect(keys).toContainEqual({ _content_type_uid: 1, uid: 1 })
    const unique = created.find((c) => c.args[1] && c.args[1].unique)
    expect(unique.args[0]).toEqual({ _content_type_uid: 1, locale: 1, uid: 1 })
    expect(unique.args[1].partialFilterExpression).toEqual({ _content_type_uid: { $gte: 'a' } })
    // assets and schemas must stay outside the unique index
    expect('_assets' < 'a').toBe(true)
    expect('_content_types' < 'a').toBe(true)
  })

  test('an equal index with another name does not fail the start', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.createIndex = () => { const e: any = new Error('exists'); e.code = 85; throw e }
    await expect(boot(db)).resolves.toBeDefined()
  })

  test('a failing index build (duplicates) does not fail the start', async () => {
    const db = makeDb(['en-us.contents'])
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    db.handlers.createIndex = () => { const e: any = new Error('dup'); e.code = 11000; throw e }
    await expect(boot(db)).resolves.toBeDefined()
    warn.mockRestore()
  })

  test('R3: a failing listCollections does not fail the start and warns once', async () => {
    const db = makeDb(['en-us.contents'])
    db.listCollections = () => ({ toArray: () => Promise.reject(Object.assign(new Error('not allowed'), { code: 13 })) })
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    await expect(boot(db)).resolves.toBeDefined()
    const calls = warn.mock.calls.map((c) => c.join(' '))
    warn.mockRestore()
    expect(calls.length).toBe(1)
    expect(calls[0]).toContain('13')
  })

  test('R6: codes 85 and 86 are logged with their meaning, once per index', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.createIndex = (_c, args) => {
      throw Object.assign(new Error('conflict'), { code: args[1].unique ? 85 : 86 })
    }
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { mongo } = await boot(db)
    await mongo.publish(entry())
    const calls = warn.mock.calls.map((c) => c.join(' '))
    warn.mockRestore()
    expect(calls.length).toBe(3)
    expect(calls.some((c) => c.includes('85') && c.includes('cs_entry_key_unique'))).toBe(true)
    expect(calls.some((c) => c.includes('86') && c.includes('cs_content_lookup'))).toBe(true)
  })

  test('R7: the duplicate key warning says what to do', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.createIndex = () => { throw Object.assign(new Error('dup'), { code: 11000 }) }
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    await boot(db)
    const calls = warn.mock.calls.map((c) => c.join(' '))
    warn.mockRestore()
    expect(calls[0]).toContain('createIndexes')
    expect(calls[0]).toContain('11000')
  })

  test('first write to a new locale creates its indexes once', async () => {
    const db = makeDb([])
    const { mongo } = await boot(db)
    await mongo.publish(entry({ locale: 'de-de' }))
    await mongo.publish(entry({ locale: 'de-de', uid: 'e2' }))
    expect(ops(db, 'createIndex').filter((c) => c.coll === 'de-de.contents').length).toBe(3)
  })

  test('the default sort of the SDK has an index', async () => {
    const db = makeDb([])
    const { mongo } = await boot(db, {})
    await mongo.publish(entry())
    expect(ops(db, 'createIndex').map((c) => c.args)).toContainEqual([
      { _content_type_uid: 1, locale: 1, updated_at: -1 }, { name: 'cs_entry_updated_at' },
    ])
  })

  test('createIndexes false skips index creation', async () => {
    const db = makeDb(['en-us.contents'])
    const { mongo } = await boot(db, { contentStore: { createIndexes: false } })
    await mongo.publish(entry())
    expect(ops(db, 'createIndex').length).toBe(0)
  })

  test('indexes config adds keys to the lookup index', async () => {
    const db = makeDb(['en-us.contents'])
    await boot(db, { contentStore: { indexes: { title: 1 } } })
    expect(ops(db, 'createIndex').map((c) => c.args[0])).toContainEqual({ _content_type_uid: 1, uid: 1, title: 1 })
  })
})

describe('C5 asset upsert is awaited', () => {
  test('a failed asset write rejects', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.updateOne = () => { throw new Error('write failed') }
    const { mongo } = await boot(db)
    await expect(mongo.publishAsset(asset())).rejects.toThrow('write failed')
  })
})

describe('C7 asset unpublish with the current driver result shape', () => {
  test('removes the file when findOneAndDelete returns the document', async () => {
    const db = makeDb(['en-us.contents'])
    const removed = asset({ url: 'https://x/old.png' })
    db.handlers.findOneAndDelete = () => removed
    db.handlers.find = () => []
    const { mongo, assetStore } = await boot(db)
    await mongo.unpublish({ _content_type_uid: '_assets', locale: 'en-us', uid: 'a1' })
    expect(assetStore.calls.filter((c) => c[0] === 'unpublish').length).toBe(1)
    expect(ops(db, 'find')[0].args[0].url).toBe('https://x/old.png')
  })
})

describe('C8 delete content type', () => {
  test('a failing delete rejects instead of hanging', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.deleteMany = () => { throw new Error('boom') }
    const { mongo } = await boot(db)
    const result = await Promise.race([
      mongo.delete({ _content_type_uid: '_content_types', uid: 'blog' }).then(() => 'resolved', (e) => 'rejected: ' + e.message),
      new Promise((r) => setTimeout(() => r('hung'), 300)),
    ])
    expect(result).toBe('rejected: boom')
  })
})

describe('C13 asset metadata only and failed download', () => {
  test('default downloads the file', async () => {
    const db = makeDb(['en-us.contents'])
    const { mongo, assetStore } = await boot(db)
    const { _version, ...first } = asset()
    await mongo.publish(first)
    expect(assetStore.calls.filter((c) => c[0] === 'download').length).toBe(1)
    expect(ops(db, 'findOneAndDelete').length).toBe(0)
  })

  test('assetMetadataOnly stores the document and never downloads or removes a file', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.findOneAndDelete = () => asset({ url: 'https://x/old.png' })
    const { mongo, assetStore } = await boot(db, { contentStore: { assetMetadataOnly: true } })
    await mongo.publish(asset())
    expect(assetStore.calls.length).toBe(0)
    expect(ops(db, 'updateOne').length).toBe(1)
  })

  test('a failed download on republish leaves the stored asset in place', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makeAssetStore()
    store.download = () => Promise.reject(new Error('download failed'))
    const { mongo } = await boot(db, {}, store)
    await expect(mongo.publish(asset())).rejects.toThrow('download failed')
    expect(ops(db, 'findOneAndDelete').length).toBe(0)
    expect(ops(db, 'updateOne').length).toBe(0)
  })

  test('republish with the same url does not delete the freshly downloaded file', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.findOneAndDelete = () => asset()
    db.handlers.find = () => []
    const { mongo, assetStore } = await boot(db)
    await mongo.publish(asset())
    expect(assetStore.calls.filter((c) => c[0] === 'unpublish').length).toBe(0)
    expect(ops(db, 'updateOne').length).toBe(1)
  })
})

describe('R1 republish never removes the file it just downloaded', () => {
  const oldDoc = (filename) => asset({ url: 'https://x/v1/' + filename, filename, _internal_url: 'en-us/a1/' + filename })

  test('new url, same file name: the downloaded file survives', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    store.files.add('en-us/a1/a.png')
    db.handlers.findOneAndDelete = () => oldDoc('a.png')
    db.handlers.find = () => []
    const { mongo } = await boot(db, {}, store)
    await mongo.publish(asset({ url: 'https://x/v2/a.png', filename: 'a.png' }))
    expect(Array.from(store.files)).toEqual(['en-us/a1/a.png'])
    expect(ops(db, 'updateOne').length).toBe(1)
  })

  test('new url, new file name: the old file is removed after the download', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    store.files.add('en-us/a1/old.png')
    db.handlers.findOneAndDelete = () => oldDoc('old.png')
    db.handlers.find = () => []
    const { mongo } = await boot(db, {}, store)
    await mongo.publish(asset({ url: 'https://x/v2/new.png', filename: 'new.png' }))
    expect(Array.from(store.files)).toEqual(['en-us/a1/new.png'])
    expect(store.calls.map((c) => c[0])).toEqual(['download', 'unpublish'])
  })

  test('N2: old document without a location, same file name: the file is kept', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    db.handlers.findOneAndDelete = () => asset({ url: 'https://x/v1/a.png', filename: 'a.png' })
    db.handlers.find = () => []
    const { mongo } = await boot(db, {}, store)
    await mongo.publish(asset({ url: 'https://x/v2/a.png', filename: 'a.png' }))
    expect(Array.from(store.files)).toEqual(['en-us/a1/a.png'])
    expect(store.calls.map((c) => c[0])).toEqual(['download'])
  })

  test('A-F4: old document without a location and another file name: the file is kept', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    db.handlers.findOneAndDelete = () => asset({ url: 'https://x/v1/old.png', filename: 'old.png' })
    db.handlers.find = () => []
    const { mongo } = await boot(db, {}, store)
    await mongo.publish(asset({ url: 'https://x/v2/new.png', filename: 'new.png' }))
    expect(store.calls.map((c) => c[0])).toEqual(['download'])
    expect(Array.from(store.files)).toEqual(['en-us/a1/new.png'])
  })

  test('A-F4: only the old side has a location and another file name: the file is kept', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    db.handlers.findOneAndDelete = () => oldDoc('old.png')
    db.handlers.find = () => []
    store.download = (a) => { store.calls.push(['download', a]); store.files.add('en-us/a1/new.png'); return Promise.resolve(a) }
    const { mongo } = await boot(db, {}, store)
    await mongo.publish(asset({ url: 'https://x/v2/new.png', filename: 'new.png' }))
    expect(store.calls.map((c) => c[0])).toEqual(['download'])
  })

  test('A-F8: a file name that changes in case only keeps the file on a case insensitive filesystem', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore(true)
    db.handlers.findOneAndDelete = () => asset({ url: 'https://x/v1/photo.png', filename: 'photo.png', _internal_url: 'en-us/a1/photo.png' })
    db.handlers.find = () => []
    const { mongo } = await boot(db, {}, store)
    await mongo.publish(asset({ url: 'https://x/v2/Photo.png', filename: 'Photo.png' }))
    expect(Array.from(store.files)).toEqual(['en-us/a1/photo.png'])
    expect(store.calls.map((c) => c[0])).toEqual(['download'])
  })

  test.each([['stra\u00dfe.png', 'STRASSE.png'], ['\u017fun.png', 'sun.png'], ['\ufb01le.png', 'file.png'],
    ['\u03bf\u03b4\u03bf\u03c2.png', '\u039f\u0394\u039f\u03a3.png'],
    ['\u0390.png', '\u03aa\u0301.png'], ['\u1fe3.png', '\u03ab\u0301.png']])(
    'B-1: names that a case insensitive disk folds together keep the file (%s, %s)', async (oldName, newName) => {
      const db = makeDb(['en-us.contents'])
      const store = makePathAssetStore()
      db.handlers.findOneAndDelete = () => asset({ url: 'https://x/v1/' + oldName, filename: oldName, _internal_url: 'en-us/a1/' + oldName })
      db.handlers.find = () => []
      const { mongo } = await boot(db, {}, store)
      await mongo.publish(asset({ url: 'https://x/v2/' + newName, filename: newName }))
      expect(store.calls.map((c) => c[0])).toEqual(['download'])
    })

  test('A-F2: a store that throws instead of rejecting does not stop the upsert', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    store.unpublish = () => { throw new Error('sync throw') }
    db.handlers.findOneAndDelete = () => oldDoc('old.png')
    db.handlers.find = () => []
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { mongo } = await boot(db, {}, store)
    await expect(mongo.publish(asset({ url: 'https://x/v2/new.png', filename: 'new.png' }))).resolves.toBeDefined()
    warn.mockRestore()
    expect(ops(db, 'updateOne').length).toBe(1)
  })

  test('N2: only the old side has a location: the file is kept', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    store.download = (a) => { store.calls.push(['download', a]); store.files.add('en-us/a1/a.png'); return Promise.resolve(a) }
    db.handlers.findOneAndDelete = () => oldDoc('a.png')
    db.handlers.find = () => []
    const { mongo } = await boot(db, {}, store)
    await mongo.publish(asset({ url: 'https://x/v2/a.png', filename: 'a.png' }))
    expect(Array.from(store.files)).toEqual(['en-us/a1/a.png'])
    expect(store.calls.map((c) => c[0])).toEqual(['download'])
  })

  test('N2: same file name but a changed location pattern: the file is kept', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    db.handlers.findOneAndDelete = () => asset({ url: 'https://x/v1/a.png', filename: 'a.png', _internal_url: 'old-pattern/a.png' })
    db.handlers.find = () => []
    const { mongo } = await boot(db, {}, store)
    await mongo.publish(asset({ url: 'https://x/v2/a.png', filename: 'a.png' }))
    expect(Array.from(store.files)).toEqual(['en-us/a1/a.png'])
  })

  test('N3: a rejected removal of the old file does not stop the upsert, and warns once', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    store.unpublish = () => Promise.reject(new Error('permission denied'))
    db.handlers.findOneAndDelete = () => oldDoc('old.png')
    db.handlers.find = () => []
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    const { mongo } = await boot(db, {}, store)
    await expect(mongo.publish(asset({ url: 'https://x/v2/new.png', filename: 'new.png' }))).resolves.toBeDefined()
    const calls = warn.mock.calls.map((c) => c.join(' '))
    warn.mockRestore()
    expect(ops(db, 'updateOne').length).toBe(1)
    expect(calls.length).toBe(1)
    expect(calls[0]).toContain('a1')
    expect(calls[0]).toContain('en-us')
  })

  test('N3: the plain unpublish path still rejects when the file removal fails', async () => {
    const db = makeDb(['en-us.contents'])
    const store = makePathAssetStore()
    store.unpublish = () => Promise.reject(new Error('permission denied'))
    db.handlers.findOneAndDelete = () => oldDoc('old.png')
    db.handlers.find = () => []
    const { mongo } = await boot(db, {}, store)
    await expect(mongo.unpublish({ _content_type_uid: '_assets', locale: 'en-us', uid: 'a1' })).rejects.toThrow('permission denied')
  })

  test('no _internal_url on either side falls back to the url compare', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.findOneAndDelete = () => asset({ url: 'https://x/old.png' })
    db.handlers.find = () => []
    const { mongo, assetStore } = await boot(db)
    await mongo.publish(asset({ url: 'https://x/new.png' }))
    expect(assetStore.calls.map((c) => c[0])).toEqual(['download', 'unpublish'])
  })
})

describe('R2 asset lookups carry the content type key', () => {
  test('asset upsert and unpublish filters start with _content_type_uid', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.findOneAndDelete = () => null
    const { mongo } = await boot(db)
    await mongo.publish(asset())
    expect(ops(db, 'updateOne')[0].args[0]._content_type_uid).toBe('_assets')
    expect(ops(db, 'findOneAndDelete')[0].args[0]._content_type_uid).toBe('_assets')
  })
})

describe('R9 assetMetadataOnly never touches files', () => {
  test('unpublish and delete do not call the asset store', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.findOneAndDelete = () => asset({ url: 'https://x/old.png' })
    db.handlers.find = () => [asset()]
    const { mongo, assetStore } = await boot(db, { contentStore: { assetMetadataOnly: true } })
    await mongo.unpublish({ _content_type_uid: '_assets', locale: 'en-us', uid: 'a1' })
    await mongo.delete({ _content_type_uid: '_assets', locale: 'en-us', uid: 'a1' })
    expect(assetStore.calls.length).toBe(0)
    expect(ops(db, 'deleteMany').length).toBe(1)
  })
})

describe('M5 and M6', () => {
  test('N5: the string "false" turns assetMetadataOnly and createIndexes off too', async () => {
    const db = makeDb(['en-us.contents'])
    const { mongo, assetStore } = await boot(db, { contentStore: { assetMetadataOnly: 'false', createIndexes: 'false' } })
    await mongo.publish(asset())
    expect(assetStore.calls.filter((c) => c[0] === 'download').length).toBe(1)
    expect(ops(db, 'createIndex').length).toBe(0)
  })

  test('M5: a collection with a bad prefix does not break a content type delete', async () => {
    const db = makeDb(['en-us.contents', 'my backup.contents'])
    const { mongo } = await boot(db)
    await expect(mongo.delete({ _content_type_uid: '_content_types', uid: 'blog' })).resolves.toBeDefined()
    expect(ops(db, 'deleteMany').map((c) => c.coll)).toEqual(['en-us.contents'])
  })

  test('M6: the string "false" counts as false for backwardCompatibility', async () => {
    const db = makeDb(['en-us.contents'])
    const { mongo } = await boot(db, { contentStore: { backwardCompatibility: 'false' } })
    await mongo.publish(entry())
    expect(ops(db, 'replaceOne').length).toBe(1)
  })

  test('M6: an asset document with its own ok and value fields is not read as the old result shape', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.findOneAndDelete = () => asset({ ok: 1, value: 'x', url: 'https://x/old.png' })
    db.handlers.find = () => []
    const { mongo, assetStore } = await boot(db)
    await mongo.unpublish({ _content_type_uid: '_assets', locale: 'en-us', uid: 'a1' })
    expect(assetStore.calls.length).toBe(1)
    expect(assetStore.calls[0][1].url).toBe('https://x/old.png')
  })
})

describe('C4 publish replaces the document only when backwardCompatibility is false', () => {
  test('default keeps $set', async () => {
    const db = makeDb(['en-us.contents'])
    const { mongo } = await boot(db)
    await mongo.publish(entry())
    expect(ops(db, 'updateOne').length).toBe(1)
    expect(ops(db, 'updateOne')[0].args[1].$set.title).toBe('a')
    expect(ops(db, 'replaceOne').length).toBe(0)
  })

  test('an explicit false survives the config merge and replaces', async () => {
    const db = makeDb(['en-us.contents'])
    const { mongo } = await boot(db, { contentStore: { backwardCompatibility: false } })
    await mongo.publish(entry())
    expect(ops(db, 'replaceOne').length).toBe(1)
    expect(ops(db, 'replaceOne')[0].args[1].title).toBe('a')
    expect(ops(db, 'replaceOne')[0].args[2].upsert).toBe(true)
    expect(ops(db, 'updateOne').length).toBe(0)
  })

  test('collection names do not change with the option', async () => {
    const db = makeDb(['en-us.contents'])
    const { mongo } = await boot(db, { contentStore: { backwardCompatibility: false } })
    await mongo.updateContentType({ _content_type_uid: '_content_types', locale: 'en-us', uid: 'blog' })
    expect(ops(db, 'replaceOne')[0].coll).toBe('en-us.contents')
  })
})

describe('C3 embedded schema', () => {
  test('default keeps _content_type, the unwantedKeys switch removes it', async () => {
    const db = makeDb(['en-us.contents'])
    const a = await boot(db)
    await a.mongo.publish(entry({ _content_type: { schema: [] } }))
    expect(ops(db, 'updateOne')[0].args[1].$set._content_type).toBeDefined()

    const db2 = makeDb(['en-us.contents'])
    const b = await boot(db2, { contentStore: { unwantedKeys: { entry: { _content_type: true } } } })
    await b.mongo.publish(entry({ _content_type: { schema: [] } }))
    expect(ops(db2, 'updateOne')[0].args[1].$set._content_type).toBeUndefined()
  })
})

describe('C10 concurrent upsert on the unique key', () => {
  test('a duplicate key error on upsert is retried once', async () => {
    const db = makeDb(['en-us.contents'])
    let n = 0
    db.handlers.updateOne = () => { if (n++ === 0) { const e: any = new Error('dup'); e.code = 11000; throw e } return {} }
    const { mongo } = await boot(db)
    await mongo.publish(entry())
    expect(ops(db, 'updateOne').length).toBe(2)
  })
})

describe('T2 duplicate key retry limits', () => {
  const dup = () => Object.assign(new Error('dup'), { code: 11000 })

  test('a second duplicate key error rejects and does not loop', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.updateOne = () => { throw dup() }
    const { mongo } = await boot(db)
    await expect(mongo.publish(entry())).rejects.toThrow('dup')
    expect(ops(db, 'updateOne').length).toBe(2)
  })

  test('replaceOne is retried once as well', async () => {
    const db = makeDb(['en-us.contents'])
    let n = 0
    db.handlers.replaceOne = () => { if (n++ === 0) { throw dup() } return {} }
    const { mongo } = await boot(db, { contentStore: { backwardCompatibility: false } })
    await mongo.publish(entry())
    expect(ops(db, 'replaceOne').length).toBe(2)
  })

  test('a content type upsert is retried once', async () => {
    const db = makeDb(['en-us.contents'])
    let n = 0
    db.handlers.updateOne = () => { if (n++ === 0) { throw dup() } return {} }
    const { mongo } = await boot(db)
    await mongo.updateContentType({ _content_type_uid: '_content_types', locale: 'en-us', uid: 'blog' })
    expect(ops(db, 'updateOne').length).toBe(2)
  })

  test('another error is not retried', async () => {
    const db = makeDb(['en-us.contents'])
    db.handlers.updateOne = () => { throw new Error('other') }
    const { mongo } = await boot(db)
    await expect(mongo.publish(entry())).rejects.toThrow('other')
    expect(ops(db, 'updateOne').length).toBe(1)
  })
})

describe('C11 option defaults', () => {
  test('server selection timeout has a default, the user wins, pool and socket timeouts stay with the driver', async () => {
    const db = makeDb([])
    const a = await boot(db)
    const o = a.mongo.config.options
    expect(o.connectTimeoutMS).toBe(15000)
    expect(o.serverSelectionTimeoutMS).toBe(30000)
    // R5 and R10: no default that can cut an index build or a long delete, or change pool behaviour
    expect(o.socketTimeoutMS).toBeUndefined()
    expect(o.maxPoolSize).toBeUndefined()
    expect(o.waitQueueTimeoutMS).toBeUndefined()
    const b = await boot(makeDb([]), { contentStore: { options: { maxPoolSize: 7 } } })
    expect(b.mongo.config.options.maxPoolSize).toBe(7)
  })
})

describe('C12 key validation', () => {
  test('bad locale or uid never reaches the database', async () => {
    const db = makeDb([])
    const { mongo } = await boot(db)
    await expect(mongo.publish(entry({ locale: 'en$us' }))).rejects.toThrow()
    await expect(mongo.publish(entry({ locale: 'en.us' }))).rejects.toThrow()
    await expect(mongo.publish(entry({ locale: '' }))).rejects.toThrow()
    await expect(mongo.publish(entry({ uid: { $ne: null } }))).rejects.toThrow()
    await expect(mongo.delete(entry({ uid: { $ne: null } }))).rejects.toThrow()
    expect(db.calls.length).toBe(0)
  })

  test('normal locales are accepted', async () => {
    const db = makeDb([])
    const { mongo } = await boot(db)
    await expect(mongo.publish(entry({ locale: 'zh-hans-cn' }))).resolves.toBeDefined()
  })
})
