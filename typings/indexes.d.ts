/*!
* Contentstack Mongodb Content Connector
* Copyright (c) 2019 Contentstack LLC
* MIT Licensed
*/
export declare const LOOKUP_INDEX_NAME = "cs_content_lookup";
export declare const ENTRY_KEY_INDEX_NAME = "cs_entry_key_unique";
export declare const SORT_INDEX_NAME = "cs_entry_updated_at";
export declare const getIndexSpecs: (contentStore: any) => ({
    keys: any;
    options: {
        name: string;
        partialFilterExpression?: undefined;
        unique?: undefined;
    };
} | {
    keys: {
        _content_type_uid: number;
        locale: number;
        uid: number;
    };
    options: {
        name: string;
        partialFilterExpression: {
            _content_type_uid: {
                $gte: string;
            };
        };
        unique: boolean;
    };
})[];
export declare const ensureCollectionIndexes: (db: any, collectionName: string, contentStore: any) => Promise<void>;
