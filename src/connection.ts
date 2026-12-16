/*!
* Contentstack Mongodb Content Connector
* Copyright (c) 2019 Contentstack LLC
* MIT Licensed
*/

import Debug from 'debug'
import { Db, MongoClient } from 'mongodb'
import { describeHosts, removeLegacyOptions } from './util/mask'
import { validateMongodbConfig } from './util/validations'
import { MESSAGES } from './util/messages'

const debug = Debug('connection')
interface IMongo {
  db: Db,
  client: any
}

const instance: IMongo = ({} as any)

/**
 * @summary
 * {Singleton}: Establishes connection to mongodb
 * @description
 * Handles config validation and connection establishment with mongo server.
 * Indexes are created by the Mongodb class, see indexes.ts
 * @param {Object} config - Content connector config
 */
export const connect = (config) => {
  return new Promise((resolve, reject) => {
    try {
      if (Object.keys(instance).length !== 0) {
        return resolve(instance)
      }
      const mongoConfig = config.contentStore
      validateMongodbConfig(mongoConfig)
      const connectionUri = mongoConfig.url || mongoConfig.uri
      const dbName = mongoConfig.dbName
      const cleaned = removeLegacyOptions(mongoConfig.options)
      const options = cleaned.options
      if (cleaned.removed.length) {
        console.warn(MESSAGES.CONNECTION.OPTIONS_REMOVED(cleaned.removed))
      }
      const hosts = describeHosts(connectionUri)

      debug(MESSAGES.CONNECTION.HOSTS, hosts)
      debug(MESSAGES.CONNECTION.DB_NAME, dbName)
      debug(MESSAGES.CONNECTION.COLLECTION_NAMES, mongoConfig.collection)

      const client = new MongoClient(connectionUri, options)

      return client.connect().then(() => {
        instance.db = client.db(dbName)
        instance.client = client
        console.info(MESSAGES.CONNECTION.SUCCESS(hosts))

        return resolve(instance)
      })
      .catch(reject)
    } catch (error) {
      return reject(error)
    }
  })
}
