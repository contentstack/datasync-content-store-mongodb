/*!
* Contentstack Mongodb Content Connector
* Copyright (c) 2019 Contentstack LLC
* MIT Licensed
*/

/**
 * @summary
 * Internal default config. This can be overriden!
 */
export const config = {
  contentStore: {
    // true keeps the old behaviour of the fixes behind this option (publish uses $set).
    // false turns the new behaviour on (publish replaces the document).
    backwardCompatibility: true,
    // Set to false to skip index creation (for example when a DBA owns the indexes).
    createIndexes: true,
    // Set to true to store asset metadata without downloading the file with the asset store.
    assetMetadataOnly: false,
    // Key pattern of the lookup index. Keys given by the user are added to it.
    indexes: {
      _content_type_uid: 1,
      uid: 1,
    },
    collection: {
      asset: 'contents',
      entry: 'contents',
      schema: 'contents',
    },
    // Proposed
    // db: {
    //   name: 'contentstack-db',
    //   // this can be provided via environment MONGO_PASSWD
    //   password: '',
    //   servers: [
    //     {
    //       host: '',
    //       port: '',
    //     },
    //   ],
    //   // this can be provided via environment MONGO_UNAME
    //   username: '',
    // },
    dbName: 'contentstack-db',
    // http://mongodb.github.io/node-mongodb-native/3.1/api/MongoClient.html
    options: {
      connectTimeoutMS: 15000,
      noDelay: true,
      serverSelectionTimeoutMS: 30000,
    },
    unwantedKeys: {
      asset: {
        _checkpoint: true,
        _event_at: true,
        _workflow: true,
        created_by: true,
        publish_details: true,
        _type: true,
        updated_by: true,
      },
      contentType: {
        DEFAULT_ACL: true,
        SYS_ACL: true,
        _workflow: true,
        abilities: true,
        created_by: true,
        last_activity: true,
        updated_by: true,
      },
      entry: {
        _checkpoint: true,
        _event_at: true,
        _workflow: true,
        created_by: true,
        publish_details: true,
        _type: true,
        updated_by: true,
      },
    },
    uri: 'mongodb://localhost:27017',
  },
}
