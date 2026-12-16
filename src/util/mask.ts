/*!
* Contentstack Mongodb Content Connector
* Copyright (c) 2019 Contentstack LLC
* MIT Licensed
*/

const HOST_PATTERN = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/

/**
 * @summary Host names of a connection URI, safe to log
 * @description
 * The URI and the options are never logged. Only the host list is, and only when the URI
 * parses cleanly. A URI that has an `@` after the authority, more than one `@` in it, or a host that
 * is not a plain host name with an optional port, gives an empty string.
 */
export const describeHosts = (uri: any): string => {
  if (typeof uri !== 'string') {
    return ''
  }
  const match = /^mongodb(?:\+srv)?:\/\/([^/?#]*)/.exec(uri)
  if (!match) {
    return ''
  }
  const authority = match[1]
  const rest = uri.slice(match[0].length)
  // An '@' after the authority, or more than one in it, means the user info may contain
  // a raw '@', '/' or '?'. Part of a password could then look like a host, so print nothing.
  if (rest.indexOf('@') !== -1 || authority.split('@').length > 2) {
    return ''
  }
  const hosts = authority.slice(authority.lastIndexOf('@') + 1).split(',')
  if (!hosts.length || !hosts.every((host) => HOST_PATTERN.test(host))) {
    return ''
  }

  return hosts.join(',')
}

// Options that driver 7 rejects with "option x is not supported". Old configs still carry them.
export const REMOVED_DRIVER_OPTIONS = ['useNewUrlParser', 'useUnifiedTopology', 'keepAlive',
  'autoReconnect', 'reconnectTries', 'reconnectInterval', 'bufferMaxEntries', 'sslValidate']

/**
 * @summary Copy of the options without the ones driver 7 rejects, and the names that were removed
 */
export const removeLegacyOptions = (options: any = {}) => {
  const copy = { ...options }
  const removed: string[] = []
  REMOVED_DRIVER_OPTIONS.forEach((name) => {
    if (name in copy) {
      delete copy[name]
      removed.push(name)
    }
  })

  return { options: copy, removed }
}
