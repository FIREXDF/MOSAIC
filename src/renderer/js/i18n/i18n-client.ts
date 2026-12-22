class I18nClient {
  currentLocale: string;
  translations: { [key: string]: any };
  englishTranslations: { [key: string]: any };
  availableLocales: string[];
  localeProgress: Record<string, number>;
  progressReady: Promise<void>;

  constructor() {
    this.currentLocale = 'en';
    this.translations = {};
    this.englishTranslations = {};
    this.availableLocales = ['en', 'fr'];
    this.localeProgress = {};
    this.progressReady = Promise.resolve();
  }

  async init(locale = 'en') {
    const listed = await window.electronAPI?.listLocales?.();
    if (listed?.success && listed.locales.length > 0) {
      this.availableLocales = listed.locales;
    }
    this.currentLocale = locale;
    this.localeProgress = JSON.parse(
      localStorage.getItem('localeProgress') || '{}',
    );
    this.progressReady = this.refreshProgress();
    await this.loadTranslations('en');
    this.englishTranslations = this.translations;
    if (locale !== 'en') await this.loadTranslations(locale);
    this.updateDOM();
    return this;
  }

  async refreshProgress() {
    const result = await window.electronAPI?.getLocaleProgress?.();
    if (!result?.success) return;
    this.localeProgress = result.progress;
    localStorage.setItem('localeProgress', JSON.stringify(result.progress));
  }

  async loadTranslations(locale) {
    try {
      if (window.electronAPI && window.electronAPI.loadLocale) {
        const result = await window.electronAPI.loadLocale(locale);
        if (result.success) {
          this.translations = result.translations;
          return true;
        } else {
          throw new Error(result.error || 'Failed to load locale via IPC');
        }
      }

      const urls = [
        `../locales/${locale}.json`,
        `../../locales/${locale}.json`,
        `locales/${locale}.json`,
      ];

      let lastError: Error | null = null;
      for (const url of urls) {
        try {
          const response = await fetch(url);
          if (response.ok) {
            this.translations = await response.json();
            return true;
          } else {
            lastError = new Error(
              `HTTP ${response.status}: Failed to load locale: ${locale} from ${url}`,
            );
          }
        } catch (err) {
          lastError = err;
        }
      }

      throw (
        lastError ||
        new Error(`Failed to load locale: ${locale} from all attempted paths`)
      );
    } catch (error) {
      console.error(`Failed to load translations for locale: ${locale}`, error);
      if (locale !== 'en') {
        return await this.loadTranslations('en');
      }
      return false;
    }
  }

  async changeLocale(locale) {
    if (!this.availableLocales.includes(locale)) {
      console.warn(`Locale ${locale} is not available`);
      return false;
    }

    this.currentLocale = locale;
    const loaded = await this.loadTranslations(locale);

    if (!loaded) {
      console.error(`Failed to load translations for locale: ${locale}`);
      return false;
    }

    this.updateDOM();

    setTimeout(() => {
      this.updateDOM();
    }, 100);

    localStorage.setItem('fightplanner_locale', locale);

    const event = new CustomEvent('localeChanged', { detail: { locale } });
    window.dispatchEvent(event);

    return true;
  }

  t(key: string, params: Record<string, string> = {}) {
    if (!key) {
      console.warn('Translation key is empty');
      return '';
    }

    if (!this.translations || Object.keys(this.translations).length === 0) {
      console.warn('Translations not loaded yet');
      return key;
    }

    const value =
      this.lookup(this.translations, key) ??
      this.lookup(this.englishTranslations, key);

    if (value === undefined) {
      console.warn(`Translation key not found: ${key}`);
      return key;
    }

    return this.interpolate(value, params);
  }

  lookup(translations: { [key: string]: any }, key: string) {
    const value = key
      .split('.')
      .reduce<any>((node, part) => node?.[part], translations);
    return typeof value === 'string' ? value : undefined;
  }

  interpolate(text: string, params: Record<string, string>) {
    return text.replace(/\{\{(\w+)}}/g, (match, key) => {
      return params[key] !== undefined ? params[key] : match;
    });
  }

  updateDOM() {
    const elements = document.querySelectorAll<HTMLElement>('[data-i18n]');

    let updatedCount = 0;
    elements.forEach((element) => {
      const key = element.getAttribute('data-i18n');
      if (!key) return;

      const params = this.getDataParams(element);
      const translation = this.t(key, params);

      if (
        element.hasAttribute('data-i18n-placeholder') &&
        'placeholder' in element
      ) {
        element.placeholder = translation;
        updatedCount++;
      } else if (element.hasAttribute('data-i18n-alt') && 'alt' in element) {
        element.alt = translation;
        updatedCount++;
      } else if (element.hasAttribute('data-i18n-aria-label')) {
        element.setAttribute('aria-label', translation);
        updatedCount++;
      } else if (element.hasAttribute('data-i18n-title')) {
        element.title = translation;
        updatedCount++;
      } else if (element.hasAttribute('data-i18n-html')) {
        element.innerHTML = translation;
        updatedCount++;
      } else {
        element.textContent = translation;
        updatedCount++;
      }
    });

    document.documentElement.lang = this.currentLocale;
  }

  getDataParams(element) {
    const params = {};
    const attributes = element.attributes;

    for (let i = 0; i < attributes.length; i++) {
      const attr = attributes[i];
      if (attr.name.startsWith('data-i18n-param-')) {
        const paramName = attr.name.replace('data-i18n-param-', '');
        params[paramName] = attr.value;
      }
    }

    return params;
  }

  getAvailableLocales() {
    return this.availableLocales.filter(
      (locale) =>
        locale === this.currentLocale || this.localeProgress[locale] !== 0,
    );
  }

  getLocaleName(locale: string) {
    try {
      const tag = locale.replace('_', '-');
      const name = new Intl.DisplayNames([tag], { type: 'language' }).of(tag);
      return name
        ? name.charAt(0).toLocaleUpperCase(tag) + name.slice(1)
        : locale;
    } catch {
      return locale;
    }
  }

  getCurrentLocale() {
    return this.currentLocale;
  }

  addLocale(locale) {
    if (!this.availableLocales.includes(locale)) {
      this.availableLocales.push(locale);
    }
  }

  getSavedLocale() {
    return localStorage.getItem('fightplanner_locale') || 'en';
  }
}

const i18n = new I18nClient();

window.i18n = i18n;

export type { I18nClient };
