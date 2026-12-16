
[![Contentstack](https://www.contentstack.com/docs/static/images/contentstack.png)](https://www.contentstack.com/)

Contentstack is a headless CMS with an API-first approach. It is a CMS that developers can use to build powerful cross-platform applications in their favorite languages. Build your application frontend, and Contentstack will take care of the rest. [Read More](https://www.contentstack.com/).


## Contentstack DataSync Content Store MongoDB

Contentstack DataSync lets you sync your Contentstack data with your database, enabling you to save data locally and serve content directly from your database. It is a combination of four powerful modules that is [DataSync Webhook Listener](https://github.com/contentstack/webhook-listener), [DataSync Manager](https://github.com/contentstack/datasync-manager), [DataSync Asset Store Filesystem](https://github.com/contentstack/datasync-asset-store-filesystem), DataSync Content Store — [Filesystem](https://github.com/contentstack/datasync-content-store-filesystem) and [MongoDB](https://github.com/contentstack/datasync-content-store-mongodb).

The Cotentstack MongoDB Content Store is part of Contentstack DataSync's content storage drivers and is used to store data in the MongoDB database. Any publish, unpublish, or delete action performed on content will be tracked by the  Webhook Listener and the relevant content will be synced accordingly in your MongoDB database.

###  Prerequisite

- Nodejs v20 or above
- Mongodb v3.6 or above

### Usage

This is how the datasync-content-store-filesystem is defined in the boilerplate:

```js
const assetStore = require('@contentstack/datasync-asset-store-filesystem')
const contentStore = require('@contentstack/datasync-content-store-mongodb')
const listener = require('@contentstack/webhook-listener')
const syncManager = require('@contentstack/datasync-manager')
const config = require('./config')

syncManager.setAssetStore(assetStore)
syncManager.setContentStore(contentStore)// Sets required asset store to sync manager.
syncManager.setListener(listener)
syncManager.setConfig(config)

syncManager.start()
.then(() => {
	console.log('Contentstack sync started successfully!')
})
.catch(console.error)
```

### Configuration
Here is the config table for the module:

|Property|Data Type|Default value|Description|
|--|--|--|--|
|dbName|string|contentstack-db|**Optional.** The MongoDB database name|
|collectionName|string| |**Optional.** One collection name for entries, assets and schemas. Without it, `collection: { entry, asset, schema }` is used and all three default to `contents`. Collections are named `<locale>.<name>`|
|uri|string|mongodb://localhost:27017 |**Optional.** The MongoDB connection URI|
| indexes | object |`{ _content_type_uid: 1, uid: 1 }` |**Optional.** Key pattern of the lookup index. Keys you give are added to it. See [Indexes](#indexes)|
|createIndexes|boolean|true|**Optional.** Set to false to skip index creation|
|backwardCompatibility|boolean|true|**Optional.** `true` keeps today's behaviour. `false` makes publish replace the stored document, so fields removed in Contentstack are removed here too|
|assetMetadataOnly|boolean|false|**Optional.** `true` stores asset metadata without downloading the file. The store then never calls the asset store to remove files either (republish, unpublish, delete)|
|unwantedKeys|object|**[see config below](https://github.com/contentstack/datasync-content-store-mongodb#detailed-configs)** |**Optional.** Keys to be removed, while data is being inserted|
|options|object|**[see config below](https://github.com/contentstack/datasync-content-store-mongodb#detailed-configs)** |**Optional.** The MongoDB connection options|

### Detailed configs

By default, this module uses the following internal configuration.

```js
{
  dbName: 'contentstack-db',
  collection: { asset: 'contents', entry: 'contents', schema: 'contents' },
  uri: 'mongodb://localhost:27017',
  backwardCompatibility: true,
  createIndexes: true,
  assetMetadataOnly: false,
  indexes: { _content_type_uid: 1, uid: 1 },
  unwantedKeys: {
    asset: { _checkpoint: true, _event_at: true, _workflow: true, created_by: true, publish_details: true, _type: true, updated_by: true },
    contentType: { DEFAULT_ACL: true, SYS_ACL: true, _workflow: true, abilities: true, created_by: true, last_activity: true, updated_by: true },
    entry: { _checkpoint: true, _event_at: true, _workflow: true, created_by: true, publish_details: true, _type: true, updated_by: true }
  },
  options: {
    connectTimeoutMS: 15000,
    noDelay: true,
    serverSelectionTimeoutMS: 30000
  }
}
```

Your config is merged over these defaults. `options` goes to the MongoDB driver, so you can add
`maxPoolSize`, `socketTimeoutMS`, `waitQueueTimeoutMS`, `w`, `wtimeoutMS` or any other driver option. Pool size, socket
timeout and write concern are the driver defaults unless you set them. No socket timeout is set on purpose, because a
default one would cut an index build or a long delete.

### Requirements and upgrade notes (MongoDB driver 7)

- Node 20.19 or later.
- MongoDB server 4.4 or later (driver 7 dropped 4.2).
- Driver 7 rejects `useNewUrlParser`, `useUnifiedTopology`, `keepAlive`, `autoReconnect`, `reconnectTries`, `reconnectInterval`
  and a few other old options. The store removes them from `options` and prints one warning, so an old config still starts.
  Remove them from your config to silence it.

### Asset files on republish

When an asset is published again, the store downloads the new file first, then removes the old file, unless it
may be the file just written. It keeps the old file when the file names are equal (compared without case), or when
only one side has a stored location. A file that is wrongly kept stays as one orphan; a lost file is not accepted.
On a case sensitive filesystem a name that changes in case only leaves one old file behind.
Keep `:filename` in the asset store `pattern`. With a pattern that has no `:filename` (for example `/:locale/assets/:uid`),
a change of `pattern` or `assetFolderPrefixKey` while documents exist can make a republish remove the new file.
After such a change, clear the stored assets and resync.

### Indexes

On start the store creates three indexes on every existing `<locale>.<collection>` collection, and on a new
collection at its first write. Creating an index that exists is a no-op. An equal index that exists
under another name is kept and used, with a warning (code 85). If an index cannot be built (for example duplicate entries already
exist, or another index with the same keys exists), one warning with the error code is printed per collection and the sync goes on.
If a unique build fails because of duplicates, it is tried again at every start until the duplicates are removed
or `createIndexes` is set to false. On a large existing collection the first start builds the
indexes and takes time.

|Index|Keys|Notes|
|--|--|--|
|`cs_content_lookup`|`_content_type_uid, uid` plus the keys of the `indexes` config|Serves entry, asset and schema filters. Every filter the store sends carries `_content_type_uid`, so this index can be used|
|`cs_entry_key_unique`|`_content_type_uid, locale, uid`|Unique. Partial: only documents whose `_content_type_uid` starts with a lowercase letter (entries). Assets and content type schemas share the collection and can have several documents per uid, so they are not covered|
|`cs_entry_updated_at`|`_content_type_uid, locale, updated_at` (newest first)|Serves the default sort of `datasync-mongodb-sdk`. Updates are about 5% slower with it in a local test|

Reads that filter on other fields, such as `url`, or sort by another field need their own index, see the note on
indexes in the README of `datasync-mongodb-sdk`.

Set `createIndexes: false` if you manage indexes yourself.

### Stored schema in every entry

The sync engine attaches the content type schema to each entry as `_content_type`, and the store keeps it.
To save space, remove it with `unwantedKeys: { entry: { _content_type: true } }`. `datasync-mongodb-sdk`
does not read this field. Check your own queries before you turn it on.

### Logging

The connection URI and the options are never logged. Only host names are, when the URI parses cleanly.

### Further Reading

- [Getting started with Contentstack DataSync](https://www.contentstack.com/docs/guide/synchronization/contentstack-datasync)    
- [Contentstack DataSync](https://www.contentstack.com/docs/guide/synchronization/contentstack-datasync/configuration-files-for-contentstack-datasync) doc lists the configuration for different modules

### Support and Feature requests

If you have any issues working with the library, please file an issue [here](https://github.com/contentstack/datasync-content-store-mongodb/issues) at Github.

You can send us an e-mail at [support@contentstack.com](mailto:support@contentstack.com) if you have any support or feature requests. Our support team is available 24/7 on the intercom. You can always get in touch and give us an opportunity to serve you better!

### License

This repository is published under the [MIT license](LICENSE).
