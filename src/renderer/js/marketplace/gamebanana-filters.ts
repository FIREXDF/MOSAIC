class GameBananaFiltersSection {
  manager: GameBananaDiscoverManager;

  constructor(manager: GameBananaDiscoverManager) {
    this.manager = manager;
  }

  renderGameBananaSearchControl() {
    const query = escapeHtml(this.manager.gameBananaSearchQuery);

    return `
      <label class="gamebanana-search" for="gamebanana-search-input">
        <i class="bi bi-search"></i>
        <input id="gamebanana-search-input" type="search" value="${query}" placeholder="${escapeHtml(
          this.manager.getTranslation(
            'social.searchGameBananaMods',
            'Search GameBanana mods',
          ),
        )}" autocomplete="off">
      </label>
    `;
  }

  renderGameBananaSortControl() {
    const activeSort = this.getGameBananaDiscoverSort();
    const options: {
      id: GameBananaDiscoverSort;
      label: string;
      icon: string;
    }[] = [
      {
        id: 'recent',
        label: this.manager.getTranslation('social.sortRecent', 'Recent'),
        icon: 'clock-history',
      },
      {
        id: 'popularity',
        label: this.manager.getTranslation(
          'social.sortPopularity',
          'Popularity',
        ),
        icon: 'hand-thumbs-up',
      },
      {
        id: 'downloads',
        label: this.manager.getTranslation('social.sortDownloads', 'Downloads'),
        icon: 'download',
      },
    ];

    return `
      <div class="custom-select gamebanana-sort" id="gamebanana-sort-select" role="button" tabindex="0" aria-label="${escapeHtml(
        this.manager.getTranslation(
          'social.sortDiscoverMods',
          'Sort Discover mods',
        ),
      )}">
        <div class="custom-select-trigger">
          <span class="selected-value">
            ${escapeHtml(options.find((option) => option.id === activeSort)?.label || 'Recent')}
          </span>
          <i class="bi bi-chevron-down"></i>
        </div>
        <div class="custom-select-dropdown">
          ${options
            .map(
              (option) => `
                <div class="custom-select-option ${activeSort === option.id ? 'active' : ''}" data-sort-value="${option.id}">
                  <i class="bi bi-${option.icon}"></i>
                  <span>${option.label}</span>
                </div>
              `,
            )
            .join('')}
        </div>
      </div>
    `;
  }

  renderGameBananaCategoryFilters() {
    const activeFilter = this.getGameBananaCategoryFilter();

    return `
      <div id="gamebanana-category-filter-area">
        <div class="gamebanana-category-filters" aria-label="${escapeHtml(
          this.manager.getTranslation(
            'social.discoverCategoryFilters',
            'Discover category filters',
          ),
        )}">
          ${this.getGameBananaCategoryFilters()
            .map((filter) => this.renderGameBananaCategoryFilterButton(filter))
            .join('')}
        </div>
        ${this.renderGameBananaSkinSubcategoryFilters()}
      </div>
    `;
  }

  renderGameBananaCategoryFilterButton(filter: any) {
    const activeFilter = this.getGameBananaCategoryFilter();
    const isActive = activeFilter === filter.id;
    const showSkinToggle = filter.id === 'skins' && isActive;

    return `
      <button class="gamebanana-category-filter ${isActive ? 'is-active' : ''}" type="button" data-category-filter="${filter.id}">
        <span>${filter.label}</span>
        ${
          showSkinToggle
            ? `<i class="bi bi-chevron-${this.manager.gameBananaSkinSubcategoryOpen ? 'up' : 'down'} gamebanana-skins-toggle" aria-hidden="true"></i>`
            : ''
        }
      </button>
    `;
  }

  renderGameBananaSkinSubcategoryFilters() {
    if (
      this.getGameBananaCategoryFilter() !== 'skins' ||
      !this.manager.gameBananaSkinSubcategoryOpen
    ) {
      return '';
    }

    if (!Array.isArray(this.manager.gameBananaSkinSubcategories)) {
      return `
        <div class="gamebanana-subcategory-filters">
          <span class="gamebanana-subcategory-loading">${escapeHtml(
            this.manager.getTranslation(
              'social.loadingSkins',
              'Loading skins...',
            ),
          )}</span>
        </div>
      `;
    }

    const selectedId = this.getGameBananaActiveSkinCategoryId();
    const buttons: { _idRow: number; _sName?: string }[] = [
      {
        _idRow: 3330,
        _sName: this.manager.getTranslation('social.allSkins', 'All skins'),
      },
      ...this.manager.gameBananaSkinSubcategories,
    ];
    const selected =
      buttons.find((category) => Number(category._idRow) === selectedId) ||
      buttons[0];

    return `
      <div class="gamebanana-subcategory-filters gamebanana-skin-picker" aria-label="${escapeHtml(
        this.manager.getTranslation(
          'social.skinSubcategoryFilters',
          'Skin subcategory filters',
        ),
      )}">
        <span class="gamebanana-skin-picker-label">${escapeHtml(
          this.manager.getTranslation('social.character', 'Character'),
        )}</span>
        <div class="custom-select gamebanana-skin-select" id="gamebanana-skin-select" role="button" tabindex="0" aria-label="${escapeHtml(
          this.manager.getTranslation('social.character', 'Character'),
        )}">
          <div class="custom-select-trigger">
            ${this.renderSkinCharacterIcon(selected._idRow === 3330 ? '' : selected._sName, 'selected-icon')}
            <span class="selected-value">${escapeHtml(selected._sName || 'Skins')}</span>
            <i class="bi bi-chevron-down"></i>
          </div>
          <div class="custom-select-dropdown">
            ${buttons
              .map((category) => {
                const id = Number(category._idRow);
                return `
                  <div class="custom-select-option ${selectedId === id ? 'active' : ''}" data-skin-value="${id}">
                    ${this.renderSkinCharacterIcon(id === 3330 ? '' : category._sName)}
                    <span>${escapeHtml(category._sName || 'Skins')}</span>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  renderSkinCharacterIcon(gameBananaName: string | undefined, extraClass = '') {
    const normalize = (value: string) =>
      value
        .normalize('NFD')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
    const name = normalize(gameBananaName || '');
    const entries = Object.entries(window.SSBU_CHARACTERS);
    const match =
      name &&
      (entries.find(([, info]) => normalize(info.name) === name) ||
        entries.find(([, info]) => {
          const characterName = normalize(info.name);
          return (
            characterName.startsWith(name) || name.startsWith(characterName)
          );
        }));
    const imageUrl = match ? window.CHARACTER_IMAGES[match[0]] : '';

    if (!imageUrl) {
      return `<i class="bi ${name ? 'bi-person-fill' : 'bi-people-fill'} ${extraClass}"></i>`;
    }
    return `<img class="custom-select-image ${extraClass}" src="${escapeHtml(imageUrl)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">`;
  }

  getGameBananaCategoryFilters() {
    return [
      {
        id: 'all',
        label: this.manager.getTranslation('social.all', 'All'),
      },
      {
        id: 'skins',
        label: this.manager.getTranslation('social.skins', 'Skins'),
        model: 'Mod',
        categoryId: 3330,
      },
      {
        id: 'stages',
        label: this.manager.getTranslation('social.stages', 'Stages'),
        model: 'Mod',
        categoryId: 6089,
      },
      {
        id: 'sounds',
        label: this.manager.getTranslation('social.sounds', 'Sounds'),
        model: 'Sound',
      },
      {
        id: 'effects',
        label: this.manager.getTranslation('social.effects', 'Effects'),
        model: 'Mod',
        categoryId: 1177,
      },
      {
        id: 'gameplay',
        label: this.manager.getTranslation('social.gameplay', 'Gameplay'),
        model: 'Mod',
        categoryId: 26521,
      },
      { id: 'ui', label: 'UI', model: 'Mod', categoryId: 1760 },
      {
        id: 'tools',
        label: this.manager.getTranslation('social.tools', 'Tools'),
        model: 'Tool',
      },
      {
        id: 'wips',
        label: this.manager.getTranslation('social.wips', 'WiPs'),
        model: 'Wip',
      },
    ];
  }

  getGameBananaCategoryFilter() {
    return this.manager.gameBananaCategoryFilter || 'all';
  }

  async setGameBananaCategoryFilter(filter: string) {
    const validFilter = this.getGameBananaCategoryFilters().some(
      (item) => item.id === filter,
    )
      ? filter
      : 'all';
    if (validFilter === this.getGameBananaCategoryFilter()) return;
    this.manager.gameBananaCategoryFilter = validFilter;
    if (validFilter !== 'skins') {
      this.manager.gameBananaSkinSubcategoryOpen = false;
      this.manager.gameBananaSkinSubcategoryId = null;
    }
    this.manager.gameBananaModsTotalPages = 1;

    this.refreshGameBananaCategoryFilterUI();
    this.refreshGameBananaFilteredContent();
    await this.manager.loadGameBananaModsPage(
      1,
      this.manager.gameBananaSearchQuery,
    );
  }

  async toggleGameBananaSkinSubcategories() {
    if (this.getGameBananaCategoryFilter() !== 'skins') {
      await this.setGameBananaCategoryFilter('skins');
    }

    this.manager.gameBananaSkinSubcategoryOpen =
      !this.manager.gameBananaSkinSubcategoryOpen;
    this.refreshGameBananaCategoryFilterUI();

    if (
      this.manager.gameBananaSkinSubcategoryOpen &&
      !Array.isArray(this.manager.gameBananaSkinSubcategories)
    ) {
      await this.loadGameBananaSkinSubcategories();
      this.refreshGameBananaCategoryFilterUI();
    }
  }

  async setGameBananaSkinSubcategory(categoryId: number) {
    const nextCategoryId = Number.isFinite(categoryId) ? categoryId : 3330;
    this.manager.gameBananaSkinSubcategoryId =
      nextCategoryId === 3330 ? null : nextCategoryId;
    this.manager.gameBananaModsTotalPages = 1;
    this.refreshGameBananaCategoryFilterUI();
    this.refreshGameBananaFilteredContent();
    await this.manager.loadGameBananaModsPage(
      1,
      this.manager.gameBananaSearchQuery,
    );
  }

  getGameBananaDiscoverSort() {
    const sort = this.manager.gameBananaDiscoverSort;
    return sort === 'popularity' || sort === 'downloads' ? sort : 'recent';
  }

  getGameBananaApiSort() {
    const sort = this.getGameBananaDiscoverSort();
    const apiSorts: Record<GameBananaDiscoverSort, string> = {
      recent: 'Generic_Newest',
      popularity: 'Generic_MostLiked',
      downloads: 'Generic_MostDownloaded',
    };

    return apiSorts[sort];
  }

  async setGameBananaDiscoverSort(sort: string) {
    const nextSort =
      sort === 'popularity' || sort === 'downloads' ? sort : 'recent';
    if (nextSort === this.getGameBananaDiscoverSort()) return;

    this.manager.gameBananaDiscoverSort = nextSort;
    this.refreshGameBananaSortControlUI();
    this.manager.gameBananaModsTotalPages = 1;
    await this.manager.loadGameBananaModsPage(
      1,
      this.manager.gameBananaSearchQuery,
    );
  }

  refreshGameBananaSortControlUI() {
    const sortSelect = document.querySelector<HTMLElement>(
      '#gamebanana-sort-select',
    );
    if (!sortSelect) return;

    const activeSort = this.getGameBananaDiscoverSort();
    const selectedOption = sortSelect.querySelector<HTMLElement>(
      `.custom-select-option[data-sort-value="${activeSort}"]`,
    );
    const selectedValue =
      sortSelect.querySelector<HTMLElement>('.selected-value');
    const selectedText =
      selectedOption?.querySelector<HTMLElement>('span')?.textContent ||
      'Recent';

    if (selectedValue) {
      selectedValue.textContent = selectedText;
    }

    sortSelect
      .querySelectorAll<HTMLElement>('.custom-select-option')
      .forEach((option) => {
        option.classList.toggle(
          'active',
          option.getAttribute('data-sort-value') === activeSort,
        );
      });
  }

  async loadGameBananaSkinSubcategories() {
    try {
      const response = await fetch(
        `${this.manager.GAMEBANANA_API_URL}/Util/ModCategory/NestedStructure?_idGameRow=6498`,
      );
      const categories = await response.json();
      if (!response.ok || !Array.isArray(categories)) {
        throw new Error(`GameBanana category tree failed: ${response.status}`);
      }

      const skinsCategory = categories.find(
        (category) => Number(category?._idRow) === 3330,
      );
      const children = Array.isArray(skinsCategory?._aChildren)
        ? skinsCategory._aChildren
        : [];
      this.manager.gameBananaSkinSubcategories = children
        .filter((category) => Number(category?._nItemCount || 0) > 0)
        .sort((a, b) =>
          String(a._sName || '').localeCompare(String(b._sName || '')),
        );
    } catch (error) {
      console.error(
        '[GameBanana] Error loading GameBanana skin categories:',
        error,
      );
      this.manager.gameBananaSkinSubcategories = [];
    }
  }

  refreshGameBananaCategoryFilterUI() {
    const filterArea = document.querySelector<HTMLElement>(
      '#gamebanana-category-filter-area',
    );
    if (filterArea) {
      filterArea.outerHTML = this.renderGameBananaCategoryFilters();
    }
  }

  getGameBananaActiveSkinCategoryId() {
    return this.manager.gameBananaSkinSubcategoryId || 3330;
  }

  refreshGameBananaFilteredContent() {
    this.manager.gameBananaFeaturedMods =
      this.manager.getFilteredGameBananaFeaturedMods();
    this.manager.gameBananaFeaturedIndex = 0;

    const carousel = document.querySelector<HTMLElement>(
      '#gamebanana-carousel',
    );
    if (carousel) {
      carousel.innerHTML =
        this.manager.featured.renderGameBananaFeaturedStack();
      this.manager.featured.setGameBananaFeaturedCardPositions();
    }

    const modsContent = document.querySelector<HTMLElement>(
      '#gamebanana-mods-content',
    );
    if (modsContent && this.manager.gameBananaCurrentSubfeedData) {
      modsContent.innerHTML = this.manager.renderGameBananaModsPage(
        this.manager.gameBananaCurrentSubfeedData,
      );
      this.manager.hydrateVisibleGameBananaDownloadCounts();
    }
  }

  setupGameBananaSearchEvents() {
    this.manager.setupGameBananaClickFallbackEvents();
    if (this.manager.gameBananaSearchListenerBound) return;
    this.manager.gameBananaSearchListenerBound = true;

    const setSearchFocusState = (input: HTMLInputElement, focused: boolean) => {
      const discoverContent = input.closest<HTMLElement>('#discover-content');
      if (!discoverContent) return;

      const hasQuery = input.value.trim().length > 0;
      discoverContent.classList.toggle(
        'is-searching-gamebanana',
        focused || hasQuery,
      );
    };

    document.addEventListener('focusin', (event) => {
      const input = event.target as HTMLInputElement;
      if (input?.id !== 'gamebanana-search-input') return;

      setSearchFocusState(input, true);
    });

    document.addEventListener('focusout', (event) => {
      const input = event.target as HTMLInputElement;
      if (input?.id !== 'gamebanana-search-input') return;

      setSearchFocusState(input, false);
    });

    document.addEventListener('input', (event) => {
      const input = event.target as HTMLInputElement;
      if (input?.id !== 'gamebanana-search-input') return;

      setSearchFocusState(input, document.activeElement === input);

      const query = input.value;
      if (this.manager.gameBananaSearchDebounce) {
        clearTimeout(this.manager.gameBananaSearchDebounce);
      }

      this.manager.gameBananaSearchDebounce = setTimeout(() => {
        this.manager.loadGameBananaModsPage(1, query);
      }, 350);
    });

    document.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement;
      const sortSelect = target?.closest<HTMLElement>(
        '.gamebanana-sort, .gamebanana-skin-select',
      );
      if (!sortSelect || !['Enter', ' '].includes(event.key)) return;

      event.preventDefault();
      sortSelect.classList.toggle('open');
    });

    document.addEventListener('click', (event) => {
      const target = event.target as HTMLElement;
      document
        .querySelectorAll<HTMLElement>(
          '.gamebanana-sort.open, .gamebanana-skin-select.open',
        )
        .forEach((sortSelect) => {
          if (!sortSelect.contains(target)) {
            sortSelect.classList.remove('open');
          }
        });
    });
  }
}
