import { isObject, size } from 'stac-js/src/utils.js';
import { Link, STACReference } from 'stac-js';
import Auth from '../../auth/index.js';

export default class AuthUtils {

  static getRefs(obj) {
    if (obj instanceof STACReference) {
      const refs = obj.getMetadata('auth:refs');
      if (Array.isArray(refs)) {
        return refs;
      }
    }
    return [];
  }

  static resolveAuth(obj) {
    const refs = AuthUtils.getRefs(obj);
    if (refs.length === 0) {
      return [];
    }
    // Links don't inherit metadata, their schemes are defined in the entity that contains them
    const schemes = obj instanceof Link ? obj.getContext()?.getMetadata('auth:schemes') : obj.getMetadata('auth:schemes');
    if (size(schemes) === 0) {
      return [];
    }
    return refs
      .map(ref => schemes[ref])
      .filter(ref => isObject(ref));
  }

  // Compares the fields that identify a scheme in the Authentication Scheme Object of the Authentication extension
  static matches(scheme, method) {
    if (method instanceof Auth) {
      method = method.options;
    }
    if (!isObject(scheme) || !isObject(method) || scheme.type !== method.type) {
      return false;
    }
    switch(scheme.type) {
      case 'http':
        return typeof scheme.scheme === 'string' && typeof method.scheme === 'string'
          && scheme.scheme.toLowerCase() === method.scheme.toLowerCase();
      case 'apiKey':
        return scheme.in === method.in && scheme.name === method.name;
      case 'openIdConnect':
        return typeof scheme.openIdConnectUrl === 'string' && scheme.openIdConnectUrl === method.openIdConnectUrl;
      default:
        return false;
    }
  }

  static isSupported(method, config) {
    if (method instanceof Auth) {
      method = method.options;
    }
    switch(method.type) {
      case 'http':
        return (method.scheme === 'basic');
      case 'apiKey':
        return (method.in === 'header' || method.in === 'query');
      case 'openIdConnect':
        return (config.historyMode === 'history');
      default:
        return false;
    }
  }

}
