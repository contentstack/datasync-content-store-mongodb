/*!
* Contentstack Mongodb Content Connector
* Copyright (c) 2019 Contentstack LLC
* MIT Licensed
*
*/

import { getConfig } from '../index'

export { MESSAGES } from './messages'

interface IContentStore {
  collectionName?: string,
  collection?: {
    entry: string,
    asset: string,
    schema: string,
  }
}

interface IConfig {
  contentStore: IContentStore,
  [propName: string]: any,
}

export const sanitizeConfig = (config: IConfig) => {
  if (typeof config.contentStore.collectionName === 'string' && config.contentStore.collectionName.length) {
    config.contentStore.collection.entry = config.contentStore.collectionName
    config.contentStore.collection.asset = config.contentStore.collectionName
    config.contentStore.collection.schema = config.contentStore.collectionName

    delete config.contentStore.collectionName
  }

  return config
}

const maskKeys = (json, arr, pos) => {
  const key = arr[pos]
  if (json.hasOwnProperty(key)) {
    if (pos === arr.length - 1) {
      delete json[key]
    } else {
      pos++
      maskKeys(json[key], arr, pos)
    }
  } else if (typeof json === 'object' && json instanceof Array && json.length) {
    json.forEach((sub) => {
      maskKeys(sub, arr, pos)
    })
  }
}

/**
 * @summary Remove unwanted keys from json
 * @param {Object} type - asset/entry/content_type json
 */
const filter = (type, json) => {
  const contentStore = getConfig().contentStore
  const unwantedKeys = contentStore.unwantedKeys
  if (unwantedKeys && unwantedKeys[type] && Object.keys(unwantedKeys[type]).length !== 0) {
    const keyConfig = unwantedKeys[type]
    const filterKeys = Object.keys(keyConfig)
    filterKeys.forEach((key) => {
      if (keyConfig[key]) {
        maskKeys(json, key.split('.'), 0)
      }
    })
  }

  return json
}

/**
 * @summary Remove unwanted keys from asset json
 * @param {Object} asset - Asset json
 */
export const filterAssetKeys = (asset) => {
  return filter('asset', asset)
}

/**
 * @summary Remove unwanted keys from entry json
 * @param {Object} entry - Entry json
 */
export const filterEntryKeys = (entry) => {
  return filter('entry', entry)
}

/**
 * @summary Remove unwanted keys from content type json
 * @param {Object} contentType - Content type json
 */
export const filterContentTypeKeys = (contentType) => {
  return filter('contentType', contentType)
}

// Locale codes are letters, digits, hyphen and underscore. A dot would break the
// `<locale>.<collection>` naming, a dollar sign or a null byte is illegal in a collection name.
const LOCALE_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const COLLECTION_PATTERN = /^[^$\u0000]{1,120}$/

/**
 * @summary Validate the values a collection name is built from
 */
export const assertCollectionParts = (locale: any, collectionName: any) => {
  if (typeof locale !== 'string' || !LOCALE_PATTERN.test(locale)) {
    throw new Error('locale must be a string of letters, digits, hyphen or underscore (max 64)')
  }
  if (typeof collectionName !== 'string' || !COLLECTION_PATTERN.test(collectionName)
    || collectionName.indexOf('system.') === 0) {
    throw new Error('collection name must be a non empty string without $ or null characters')
  }
}

export const getCollectionName = ({ locale, _content_type_uid }) => {
  const collection = getConfig().contentStore.collection
  let name: string
  switch (_content_type_uid) {
    case '_assets':
      name = collection.asset
      break
    case '_content_types':
      name = collection.schema
      break
    default:
      name = collection.entry
  }
  assertCollectionParts(locale, name)

  return `${locale}.${name}`
}

export const getLocalesFromCollections = (collections: {name: string, type: string}[]) => {
  const collectionConfig = getConfig().contentStore.collection
  const collectionDetails: {name: string, locale: string}[] = []

  collections.forEach((collection) => {
    const name = collection.name
    const namedArr = name.split('.')
    const locale: string = namedArr.splice(0, 1)[0]
    // collections of other tools (for example 'my backup.contents') are not ours
    if (namedArr.length > 0 && LOCALE_PATTERN.test(locale)) {
      const newCollectionName = namedArr.join('.')

      if (newCollectionName === collectionConfig.schema) {
        collectionDetails.push({
          name: collection.name,
          locale
        })
      }
    }
  })

  return collectionDetails
}
