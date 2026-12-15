import { hasText, isObject, size } from 'stac-js/src/utils.js';
import { Link, STACReference } from 'stac-js';
import Auth from '../../auth/index.js';
import i18n from '../../i18n';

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

  // Returns the referenced schemes with their keys: [{ key, scheme }]
  static resolveAuthEntries(obj) {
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
      .filter(key => isObject(schemes[key]))
      .map(key => ({ key, scheme: schemes[key] }));
  }

  static resolveAuth(obj) {
    return AuthUtils.resolveAuthEntries(obj).map(entry => entry.scheme);
  }

  static getTypeLabel(scheme) {
    const i18nKey = `authentication.schemeTypes.${scheme.type}`;
    // te() doesn't check the fallback locale, e.g. en-GB only contains the texts that differ from en
    if (i18n.global.te(i18nKey) || i18n.global.te(i18nKey, i18n.global.fallbackLocale)) {
      return i18n.global.t(i18nKey, scheme);
    }
    return String(scheme.type);
  }

  // The title, otherwise the type with the key (unless the key only repeats the type)
  static getSchemeName(scheme, key = null) {
    if (hasText(scheme.title)) {
      return scheme.title;
    }
    const type = AuthUtils.getTypeLabel(scheme);
    if (!hasText(key) || key.toLowerCase() === String(scheme.type).toLowerCase() || type.toLowerCase().includes(key.toLowerCase())) {
      return type;
    }
    return `${type} - ${key}`;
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
