/*!
* Contentstack Mongodb Content Connector
* Copyright (c) 2019 Contentstack LLC
* MIT Licensed
*/

import { isEmpty, isPlainObject } from 'lodash'

export const LOOKUP_INDEX_NAME = 'cs_content_lookup'
export const ENTRY_KEY_INDEX_NAME = 'cs_entry_key_unique'
export const SORT_INDEX_NAME = 'cs_entry_updated_at'

// 85: the same keys exist under another name or with other options.
// 86: the index name exists with other keys.
const CONFLICT_MESSAGES = {
  85: 'an index with the same keys but another name or options exists, so this one was not created',
  86: 'an index with this name but other keys exists, so the configured keys are not in use',
}

/**
 * @summary Index specs for one collection
 * @description
 * 1. Lookup index. Default keys are `_content_type_uid, uid`. The `indexes` config adds keys to it.
 * 2. Unique entry key `_content_type_uid, locale, uid`. Assets share the collection and can hold
 *    several documents per uid, so the unique index only covers documents whose `_content_type_uid`
 *    starts with a lowercase letter. Content type uids always do. `_assets` and `_content_types` do not.
 * 3. Sort index `_content_type_uid, locale, updated_at` (newest first). `datasync-mongodb-sdk` sorts by
 *    `updated_at` by default, without it every page reads and sorts the whole content type.
 */
export const getIndexSpecs = (contentStore: any) => {
  const lookupKeys: any = { _content_type_uid: 1, uid: 1 }
  if (isPlainObject(contentStore.indexes) && !isEmpty(contentStore.indexes)) {
    Object.assign(lookupKeys, contentStore.indexes)
  }

  return [
    { keys: lookupKeys, options: { name: LOOKUP_INDEX_NAME } },
    {
      keys: { _content_type_uid: 1, locale: 1, uid: 1 },
      options: {
        name: ENTRY_KEY_INDEX_NAME,
        partialFilterExpression: { _content_type_uid: { $gte: 'a' } },
        unique: true,
      },
    },
    { keys: { _content_type_uid: 1, locale: 1, updated_at: -1 }, options: { name: SORT_INDEX_NAME } },
  ]
}

/**
 * @summary Create the indexes of one collection. Idempotent, never throws.
 * @description
 * createIndex with an identical spec is a no-op on the server. A conflicting existing index
 * (same keys with another name or options) and every other error is logged once as a warning with
 * its code, and the sync goes on, since a missing index only costs speed.
 */
export const ensureCollectionIndexes = async (db: any, collectionName: string, contentStore: any) => {
  for (const spec of getIndexSpecs(contentStore)) {
    const name = spec.options.name
    try {
      await db.collection(collectionName).createIndex(spec.keys, spec.options)
    } catch (error) {
      const code = error && error.code
      let reason = 'the sync goes on without it'
      if (CONFLICT_MESSAGES[code]) {
        reason = CONFLICT_MESSAGES[code]
      } else if (code === 11000) {
        reason = 'duplicate entries exist, so the unique index was skipped. Remove the duplicates, or set createIndexes to false to stop this attempt'
      }
      // Only the code and the reason are printed, never the error text or the connection details.
      console.warn(`Index ${name} on ${collectionName}: error code ${code === undefined ? 'unknown' : code}, ${reason}.`)
    }
  }
}
