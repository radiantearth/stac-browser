<template>
  <b-dropdown variant="header" right>
    <template #button-content>
      <span :title="$t('source.language.switch')">
        <b-icon-flag /><span class="button-label">{{ $t('source.language.label', {currentLanguage}) }}</span>
      </span>
    </template>
    <b-dropdown-item v-for="l of languages" :key="l.code" class="lang-item" @click="setLocale(l.code)">
      <b-icon-check :class="{hide: isMixed || currentLocale !== l.code}" />
      <span class="title">
        <span :lang="l.code">{{ l.native }}</span>
        <template v-if="l.global && l.global !== l.native"> / <span lang="en">{{ l.global }}</span></template>
      </span>
      <template v-if="supportsLanguageExt && (!l.ui || !l.data)">
        <b-icon-info-circle :id="`language-info-${l.code}`" :class="['info', 'ms-3', l.ui ? 'text-body-tertiary' : 'text-success']" aria-hidden="true" />
        <span class="visually-hidden">{{ getPartialHint(l) }}</span>
        <b-popover :target="`language-info-${l.code}`" placement="auto" teleport-to="#stac-browser" hover focus>
          {{ getPartialHint(l) }}
        </b-popover>
      </template>
    </b-dropdown-item>
  </b-dropdown>
</template>

<script>

import { STAC } from 'stac-js';
import parseLocale, { getBest, prepareSupported } from 'stac-js/src/locales';

import { BDropdown, BDropdownItem, BPopover } from 'bootstrap-vue-next';

import { getDataLanguages, STAC_LANGUAGE_EXT } from '../i18n';
import { hasText, isObject } from 'stac-js/src/utils.js';

export default {
  name: 'LanguageChooser',
  components: {
    BDropdown,
    BDropdownItem,
    BPopover,
  },
  props: {
    data: {
      type: Object,
      default: null
    },
    locales: {
      type: Array,
      default: () => []
    },
    currentLocale: {
      type: String,
      required: true
    },
    uiLanguage: {
      type: String,
      default: null
    }
  },
  emits: ['setLocale'],
  computed: {
    dataLanguages() {
      let dataLanguages = [];
      if (this.data instanceof STAC) {
        const languages = this.data.getMetadata('languages');
        // Ensure the other languages are always an array
        if (Array.isArray(languages) && languages.length > 0) {
          dataLanguages = languages.slice();
        }
        // Add the current language of the data to the list of languages
        // No need to check the language as checks will be done in the filter below
        dataLanguages.unshift(this.data.getMetadata('language'));
      }
      // Filter out invalid languages
      return dataLanguages.filter(lang => isObject(lang) && typeof lang.code === 'string');
    },
    supportsLanguageExt() {
      return this.data instanceof STAC && this.data.supportsExtension(STAC_LANGUAGE_EXT);
    },
    shownDataLanguage() {
      const lang = this.data instanceof STAC ? this.data.getMetadata('language') : null;
      return isObject(lang) && hasText(lang.code) ? lang.code : null;
    },
    hasAlternativeDataLanguages() {
      return getDataLanguages(this.data).length > 1;
    },
    isMixed() {
      if (!this.shownDataLanguage || !this.uiLanguage || !this.hasAlternativeDataLanguages) {
        return false;
      }
      return parseLocale(this.shownDataLanguage)?.language !== parseLocale(this.uiLanguage)?.language;
    },
    currentLanguage() {
      if (this.isMixed) {
        return `${this.getNativeName(this.uiLanguage)} + ${this.getNativeName(this.shownDataLanguage)}`;
      }
      return this.getNativeName(this.currentLocale);
    },
    languages() {
      let languages = [];

      // Add all UI languages
      for(let code of this.locales) {
        const t_key = `languages.${code}.transliteration`;
        languages.push({
          code,
          native: this.$t(`languages.${code}.native`),
          global: this.$t(`languages.${code}.global`),
          transliteration: this.$te(t_key) ? this.$t(t_key) : null,
          ui: true
        });
      }

      // Add missing data languages
      const dataLanguages = getDataLanguages(this.data);
      for(let lang of dataLanguages) {
        if (!isObject(lang) || !lang.code || this.locales.includes(lang.code)) {
          continue;
        }
        let newLang = {
          code: lang.code
        };
        newLang.native = lang.name || lang.alternate || lang.code;
        newLang.global = lang.alternate || lang.name || lang.code;
        newLang.data = true;
        languages.push(newLang);
      }

      if (this.supportsLanguageExt) {
        // Determine which languages are complete
        const uiSupported = prepareSupported(this.locales);
        const dataSupported = prepareSupported(dataLanguages.map(l => l.code));
        for(let l of languages) {
          if (!l.ui) {
            l.ui = Boolean(getBest(uiSupported, l.code, null));
          }
          if (!l.data) {
            l.data = Boolean(getBest(dataSupported, l.code, null));
          }
        }
      }
      
      const collator = new Intl.Collator('en', { sensitivity: 'base' });
      return languages.sort((a,b) => {
        return collator.compare(
          a.transliteration || a.native,
          b.transliteration || b.native
        );
      });
    },
  },
  methods: {
    getPartialHint(lang) {
      return lang.ui ? this.$t('source.language.onlyUI') : this.$t('source.language.onlyData');
    },
    getNativeName(code) {
      const lang = this.languages.find(l => l.code === code);
      return lang ? lang.native : '-';
    },
    setLocale(locale) {
      this.$emit('setLocale', locale);
    }
  }  
};
</script>

<style lang="scss" scoped>
.lang-item :deep(.dropdown-item) {
  display: flex;
  align-items: center;
  svg.hide {
    opacity: 0;
  }
  > .title {
    flex: 1;
  }
}
</style>
