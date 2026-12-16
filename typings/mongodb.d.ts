/*!
 * Contentstack Mongodb Content Connector
 * Copyright (c) 2019 Contentstack LLC
 * MIT Licensed
 */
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
export declare class Mongodb {
    readonly assetStore: any;
    readonly db: any;
    readonly client: any;
    readonly config: IMongoConfig;
    readonly _config: any;
    private readonly indexed;
    constructor(mongodb: any, assetStore: any, config: IMongoConfig, appConfig: any);
    ensureStartupIndexes(): Promise<void>;
    private ensureIndexes;
    private upsertDocument;
    publish(data: any): Promise<any>;
    publishAsset(data: any): Promise<any>;
    updateContentType(contentType: any): Promise<any>;
    publishEntry(entry: any): Promise<any>;
    unpublish(data: any): Promise<any>;
    delete(data: any): Promise<unknown>;
    private unpublishEntry;
    private deleteEntry;
    private unpublishAsset;
    private deleteAsset;
    private deleteContentType;
    private deleteCT;
    private _updateReferenceFields;
    private _updateAssetFields;
}
export {};
