/*!
 * Contentstack Mongodb Content Connector
 * Copyright (c) 2019 Contentstack LLC
 * MIT Licensed
 */

import Debug from "debug";
import { cloneDeep } from "lodash";
import {
  filterAssetKeys,
  filterContentTypeKeys,
  filterEntryKeys,
  getCollectionName,
  getLocalesFromCollections,
} from "./util/index";
import { ensureCollectionIndexes } from "./indexes";
import { MESSAGES } from "./util/messages";
import {
  validateAssetDelete,
  validateAssetPublish,
  validateAssetUnpublish,
  validateContentTypeDelete,
  validateContentTypeUpdate,
  validateEntryPublish,
  validateEntryRemove,
} from "./util/validations";

const debug = Debug("mongodb-core");
const isFalse = (value: any) => value === false || value === "false";
const isOn = (value: any) => !!value && value !== "false";
let mongo = null;

interface IAssetQuery {
  _content_type_uid: string;
  uid: string;
  locale: string;
  download_id?: string;
  _version?: number;
}

interface IMongoConfig {
  dbName?: string;
  collection?: {
    entry?: string;
    asset?: string;
    schema?: string;
  };
  collectionName?: string;
  indexes?: any;
  backwardCompatibility?: boolean;
  createIndexes?: boolean;
  assetMetadataOnly?: boolean;
  [propName: string]: any;
}

/**
 * @summary
 * Mongodb connector core class
 * @description
 * Handles publish, unpublish and delete data
 * @returns
 * Mongodb class instance
 */
export class Mongodb {
  public readonly assetStore: any;
  public readonly db: any;
  public readonly client: any;
  public readonly config: IMongoConfig;
  public readonly _config: any;
  private readonly indexed: { [collection: string]: Promise<void> } = {};

  constructor(mongodb, assetStore: any, config: IMongoConfig, appConfig) {
    if (!mongo) {
      this.assetStore = assetStore;
      this.db = mongodb.db;
      this.config = config;
      this.client = mongodb.client;
      this._config = appConfig;
      mongo = this;
    }
  }

  /**
   * @summary Create indexes on the collections that already exist. Called once on start.
   * @description
   * Collections that are created later get their indexes on the first write.
   */
  public async ensureStartupIndexes() {
    // the constructor is a singleton: a second instance is empty and has nothing to do
    if (!this.config || isFalse(this.config.createIndexes)) {
      return;
    }
    const names = new Set<string>();
    const collection = this.config.collection || {};
    [collection.entry, collection.asset, collection.schema].forEach((n) => n && names.add(n));
    let existing: any[] = [];
    try {
      existing = await this.db.listCollections({}, { nameOnly: true }).toArray();
    } catch (error) {
      // Not fatal: the indexes are then created on the first write to each collection.
      console.warn(`Could not list collections to create indexes (error code ${error && error.code}). Indexes are created on first write.`);
    }
    for (const item of existing) {
      const dot = String(item.name).indexOf(".");
      if (dot > 0 && names.has(item.name.slice(dot + 1))) {
        await this.ensureIndexes(item.name);
      }
    }
  }

  /**
   * @summary Make sure a collection has its indexes. Runs once per collection and process.
   */
  private ensureIndexes(collectionName: string): Promise<void> {
    if (isFalse(this.config.createIndexes)) {
      return Promise.resolve();
    }
    if (!this.indexed[collectionName]) {
      this.indexed[collectionName] = ensureCollectionIndexes(this.db, collectionName, this.config);
    }

    return this.indexed[collectionName];
  }

  /**
   * @summary Upsert one document. Replaces it when backwardCompatibility is false, else $set.
   * @description
   * With the unique entry key index, two concurrent upserts of the same key can make one fail
   * with a duplicate key error. The document exists then, so one retry is an update.
   */
  private async upsertDocument(collectionName: string, filter: any, doc: any) {
    await this.ensureIndexes(collectionName);
    const run = () => {
      const collection = this.db.collection(collectionName);

      return isFalse(this.config.backwardCompatibility)
        ? collection.replaceOne(filter, doc, { upsert: true })
        : collection.updateOne(filter, { $set: doc }, { upsert: true });
    };
    try {
      return await run();
    } catch (error) {
      if (error && error.code === 11000) {
        return run();
      }
      throw error;
    }
  }

  /**
   * @summary Generic publish method
   * @param {Object} data - Data to be published
   * @returns {Promise} Returns a promise
   */
  public async publish(data) {
    let response: any;
    if (data._content_type_uid === "_assets") {
      response = await this.publishAsset(data);
    } else {
      response = await this.publishEntry(data);
    }

    return response;
  }

  /**
   * @summary Asset publish method
   * @param {Object} data - Asset to be published
   * @returns {Promise} Returns a promise
   */
  public async publishAsset(data) {
    debug(MESSAGES.ASSET.PUBLISH_INITIATED(data));

    let assetJSON = cloneDeep(data);
    validateAssetPublish(assetJSON);
    assetJSON = filterAssetKeys(assetJSON);

    // Download first. If it fails, the stored asset and its file are left as they were.
    const metadataOnly = isOn(this.config.assetMetadataOnly);
    let asset: any = assetJSON;
    if (!metadataOnly) {
      asset = await this.assetStore.download(assetJSON);
    }

    if (assetJSON.hasOwnProperty("_version")) {
      // Remove the published version that exists. Never remove a file that may be the one just
      // downloaded: a possible orphan is accepted, a lost file is not. The old file is removed only when
      // the location is known on both sides and differs and the file names are not equal. Without a
      // location on either side, the url decides. A failed removal is a warning, the upsert goes on.
      await this.unpublishAsset(data, (removed) => {
        // Names and locations are compared without case: on a case insensitive filesystem
        // (macOS, Windows) 'Photo.png' and 'photo.png' are one file. On a case sensitive one this can
        // leave one old file behind, which is the safe side.
        // Lower, upper, lower also folds the special letters such a disk folds (sharp s, long s, ligatures, final sigma).
        const fold = (value: any) => String(value).normalize("NFC").toLowerCase().toUpperCase().toLowerCase().normalize("NFC");
        const same = (a: any, b: any) => !!a && !!b && fold(a) === fold(b);
        const oldLocation = removed._internal_url;
        const newLocation = assetJSON._internal_url || (asset && asset._internal_url);
        if (same(removed.filename, assetJSON.filename)) {
          return true;
        }
        if (!!oldLocation !== !!newLocation) {
          return true;
        }

        return oldLocation ? same(oldLocation, newLocation) : same(removed.url, assetJSON.url);
      });
    }

    // _content_type_uid keeps the lookup index usable for this filter
    const query: IAssetQuery = {
      _content_type_uid: assetJSON._content_type_uid,
      locale: asset.locale,
      uid: asset.uid,
    };
    if (asset.hasOwnProperty("download_id")) {
      query.download_id = asset.download_id;
    } else {
      query._version = asset._version;
    }

    const collectionName = getCollectionName(asset);
    await this.ensureIndexes(collectionName);
    const result = await this.db.collection(collectionName).updateOne(
      query,
      {
        $set: assetJSON,
      },
      {
        upsert: true,
      }
    );
    debug(MESSAGES.ASSET.PUBLISH_RESULT(result));

    return data;
  }

  /**
   * @summary Content type upsert method
   * @param {Object} contentType - Content type schema object
   * @returns {Promise} Returns a promise
   */
  public async updateContentType(contentType) {
    debug(MESSAGES.ENTRY.PUBLISH_INITIATED(contentType));

    let contentTypeJSON = cloneDeep(contentType);
    validateContentTypeUpdate(contentTypeJSON);
    contentTypeJSON = filterContentTypeKeys(contentTypeJSON);

    const contentTypeUpdateResult = await this.upsertDocument(
      getCollectionName(contentTypeJSON),
      {
        _content_type_uid: contentTypeJSON._content_type_uid,
        uid: contentTypeJSON.uid,
      },
      contentTypeJSON
    );
    debug(MESSAGES.CONTENT_TYPE.UPDATE_RESULT(contentTypeUpdateResult));

    return contentType;
  }

  /**
   * @summary Entry publish method
   * @param {Object} entry - Entry to be published
   * @returns {Promise} Returns a promise
   */
  public async publishEntry(entry) {
    debug(MESSAGES.ENTRY.PUBLISH_INITIATED(entry));

    if (this._config?.enableContentReferences) {
      // Check if reference exists and update the field
      this._updateReferenceFields(
        entry,
        entry._content_type?.schema,
        "reference"
      );
    }
    if (this._config?.enableAssetReferences) {
      // Check if reference exists and update the field
      this._updateAssetFields(entry, entry._content_type?.schema, "file");
    }
    let entryJSON = cloneDeep(entry);
    validateEntryPublish(entryJSON);

    entryJSON = filterEntryKeys(entryJSON);

    const entryPublishResult = await this.upsertDocument(
      getCollectionName(entryJSON),
      {
        _content_type_uid: entryJSON._content_type_uid,
        locale: entryJSON.locale,
        uid: entryJSON.uid,
      },
      entryJSON
    );
    debug(MESSAGES.ENTRY.PUBLISH_RESULT(entryPublishResult));

    return entry;
  }

  /**
   * @summary Generic unpublish method
   * @param {Object} data - Data unpublish query info
   * @returns {Promise} Returns a promise
   */
  public async unpublish(data) {
    let result: any;
    if (data._content_type_uid === "_assets") {
      result = await this.unpublishAsset(data);
    } else {
      result = await this.unpublishEntry(data);
    }

    return result;
  }

  /**
   * @summary Generic delete method
   * @param {Object} data - Data delete query info
   * @returns {Promise} Returns a promise
   */
  public delete(data) {
    return new Promise((resolve, reject) => {
      if (data._content_type_uid === "_assets") {
        return this.deleteAsset(data).then(resolve).catch(reject);
      } else if (data._content_type_uid === "_content_types") {
        return this.deleteContentType(data).then(resolve).catch(reject);
      }

      return this.deleteEntry(data).then(resolve).catch(reject);
    });
  }

  /**
   * @summary Entry unpublish method
   * @param {Object} entry - Entry unpublish query info
   * @returns {Promise} Returns a promise
   */
  private unpublishEntry(entry) {
    debug(MESSAGES.ENTRY.DELETE_INITIATED(entry));

    return new Promise((resolve, reject) => {
      try {
        validateEntryRemove(entry);

        return this.db
          .collection(getCollectionName(entry))
          .deleteOne({
            _content_type_uid: entry._content_type_uid,
            locale: entry.locale,
            uid: entry.uid,
          })
          .then((result) => {
            debug(MESSAGES.ENTRY.DELETE_RESULT(result));

            return resolve(entry);
          })
          .catch(reject);
      } catch (error) {
        return reject(error);
      }
    });
  }

  /**
   * @summary Entry delete method
   * @param {Object} entry - Entry delete query info
   * @returns {Promise} Returns a promise
   */
  private deleteEntry(entry) {
    debug(MESSAGES.ENTRY.DELETE_INITIATED(entry));

    return new Promise((resolve, reject) => {
      try {
        validateEntryRemove(entry);

        return this.db
          .collection(getCollectionName(entry))
          .deleteMany({
            _content_type_uid: entry._content_type_uid,
            uid: entry.uid,
          })
          .then((result) => {
            debug(MESSAGES.ENTRY.DELETE_RESULT(result));

            return resolve(entry);
          })
          .catch(reject);
      } catch (error) {
        return reject(error);
      }
    });
  }

  /**
   * @summary Asset unpublish method
   * @param {Object} asset - Asset unpublish query info
   * @returns {Promise} Returns a promise
   */
  private unpublishAsset(asset, keepFile?: (removed: any) => boolean) {
    debug(MESSAGES.ASSET.UNPUBLISH_INITIATED(asset));

    return new Promise((resolve, reject) => {
      try {
        validateAssetUnpublish(asset);

        return this.db
          .collection(getCollectionName(asset))
          .findOneAndDelete({
            _content_type_uid: asset._content_type_uid,
            _version: {
              $exists: true,
            },
            locale: asset.locale,
            uid: asset.uid,
          })
          .then((found) => {
            debug(MESSAGES.ASSET.UNPUBLISH_RESULT(found));
            // The driver (v5 and later) returns the document. Older drivers returned { value, ok }.
            const removed = found && found.ok !== undefined && "value" in found && !("uid" in found) ? found.value : found;
            if (!removed) {
              return resolve(asset);
            }

            return this.db
              .collection(getCollectionName(asset))
              .find({
                _content_type_uid: asset._content_type_uid,
                download_id: {
                  $exists: true,
                },
                locale: asset.locale,
                uid: asset.uid,
                url: removed.url,
              })
              .toArray()
              .then((assets) => {
                if (assets.length === 0) {
                  debug(MESSAGES.ASSET.ONLY_PUBLISHED_PRESENT(asset));
                  // assetMetadataOnly: this store does not manage files
                  if (isOn(this.config.assetMetadataOnly) || (keepFile && keepFile(removed))) {
                    return resolve(asset);
                  }

                  return Promise.resolve()
                    .then(() => this.assetStore.unpublish(removed))
                    .then(() => resolve(asset))
                    .catch((error) => {
                      // On republish the new version must still be stored. A plain unpublish rejects.
                      if (!keepFile) {
                        throw error;
                      }
                      console.warn(`Could not remove the old file of asset ${asset.uid} (${asset.locale}), code ${error && error.code}. The new version is stored.`);

                      return resolve(asset);
                    });
                }
                debug(MESSAGES.ASSET.EXISTED_IN_MULTIPLE_FORMS);

                return resolve(asset);
              });
          })
          .catch(reject);
      } catch (error) {
        return reject(error);
      }
    });
  }

  /**
   * @summary Asset delete method
   * @param {Object} entry - Asset delete query info
   * @returns {Promise} Returns a promise
   */
  private deleteAsset(asset) {
    debug(MESSAGES.ASSET.DELETE_INITIATED(asset));

    return new Promise((resolve, reject) => {
      try {
        validateAssetDelete(asset);

        return this.db
          .collection(getCollectionName(asset))
          .find({
            _content_type_uid: "_assets",
            locale: asset.locale,
            uid: asset.uid,
          })
          .toArray()
          .then((result) => {
            if (result.length === 0) {
              debug(MESSAGES.ASSET.DOES_NOT_EXIST);

              return resolve(asset);
            }

            return this.db
              .collection(getCollectionName(asset))
              .deleteMany({
                _content_type_uid: "_assets",
                locale: asset.locale,
                uid: asset.uid,
              })
              .then(() => {
                return result;
              });
          })
          .then((result) => {
            if (isOn(this.config.assetMetadataOnly)) {
              return resolve(asset);
            }

            return this.assetStore.delete(result).then(() => resolve(asset));
          })
          .catch(reject);
      } catch (error) {
        return reject(error);
      }
    });
  }

  /**
   * @summary Content type delete method
   * @param {Object} contentType - Content type delete query info
   * @returns {Promise} Returns a promise
   */
  private async deleteContentType(contentType) {
    debug(MESSAGES.CONTENT_TYPE.DELETE_INITIATED(contentType));

    validateContentTypeDelete(contentType);

    const collectionsResult: any[] = await this.db
      .listCollections({}, { nameOnly: true })
      .toArray();
    if (collectionsResult.length === 0) {
      return contentType;
    }
    const collections: Array<{ name: string; locale: string }> =
      getLocalesFromCollections(collectionsResult);
    await Promise.all(
      collections.map((collection) => this.deleteCT(contentType.uid, collection))
    );

    return contentType;
  }

  private async deleteCT(uid, collection: { name: string; locale: string }) {
    const entriesDeleteResult = await this.db
      .collection(
        getCollectionName({
          _content_type_uid: uid,
          locale: collection.locale,
        })
      )
      .deleteMany({
        _content_type_uid: uid,
      });
    debug(MESSAGES.CONTENT_TYPE.DELETE_ENTRIES_RESULT(entriesDeleteResult));

    const contentTypeDeleteResult = await this.db
      .collection(collection.name)
      .deleteOne({
        _content_type_uid: "_content_types",
        uid,
      });
    debug(MESSAGES.CONTENT_TYPE.DELETE_RESULT(contentTypeDeleteResult));

    return 0;
  }
  // tslint:disable-next-line: max-file-line-count

  private _updateReferenceFields(data, ctSchema, fieldType) {
    for (const field of ctSchema) {
      if (field.data_type === fieldType) {
        data[field.uid] = {
          reference_to: field.reference_to?.[0],
          value: data[field.uid]?.[0]?.uid,
        };
      }
      if (field.schema) {
        this._updateReferenceFields(data[field.uid], field.schema, fieldType);
      }
    }
  }

  private _updateAssetFields(data, ctSchema, fieldType) {
    for (const field of ctSchema) {
      if (field.data_type === fieldType) {
        data[field.uid] = {
          reference_to: "_assets",
          value: data[field.uid],
        };
      }
      if (field.schema) {
        this._updateAssetFields(data[field.uid], field.schema, fieldType);
      }
    }
  }
}
