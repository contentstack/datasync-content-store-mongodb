/*!
* Contentstack Mongodb Content Connector
* Copyright (c) 2019 Contentstack LLC
* MIT Licensed
*/
export declare const describeHosts: (uri: any) => string;
export declare const REMOVED_DRIVER_OPTIONS: string[];
export declare const removeLegacyOptions: (options?: any) => {
    options: any;
    removed: string[];
};
