/*!
* Contentstack Mongodb Content Connector
* Copyright (c) 2019 Contentstack LLC
* MIT Licensed
*/
export declare const config: {
    contentStore: {
        backwardCompatibility: boolean;
        createIndexes: boolean;
        assetMetadataOnly: boolean;
        indexes: {
            _content_type_uid: number;
            uid: number;
        };
        collection: {
            asset: string;
            entry: string;
            schema: string;
        };
        dbName: string;
        options: {
            connectTimeoutMS: number;
            noDelay: boolean;
            serverSelectionTimeoutMS: number;
        };
        unwantedKeys: {
            asset: {
                _checkpoint: boolean;
                _event_at: boolean;
                _workflow: boolean;
                created_by: boolean;
                publish_details: boolean;
                _type: boolean;
                updated_by: boolean;
            };
            contentType: {
                DEFAULT_ACL: boolean;
                SYS_ACL: boolean;
                _workflow: boolean;
                abilities: boolean;
                created_by: boolean;
                last_activity: boolean;
                updated_by: boolean;
            };
            entry: {
                _checkpoint: boolean;
                _event_at: boolean;
                _workflow: boolean;
                created_by: boolean;
                publish_details: boolean;
                _type: boolean;
                updated_by: boolean;
            };
        };
        uri: string;
    };
};
