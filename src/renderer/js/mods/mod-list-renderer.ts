import type { ModManager } from './mod-manager';

class ModListRenderer {
  modManager: ModManager;
  intersectionObserver: IntersectionObserver | null;
  cardObserver: IntersectionObserver | null = null;
  gridDetail: HTMLElement | null = null;
  gridDetailObserver: ResizeObserver | null = null;
  gridDetailWidth = 0;

  constructor(modManager: ModManager) {
    this.modManager = modManager;
    this.intersectionObserver = null;

    this.setupIntersectionObserver();
  }

  t(key: string, fallback: string, params: Record<string, string> = {}) {
    const translated = window.i18n?.t?.(key, params);
    return translated && translated !== key ? translated : fallback;
  }

  gameBananaLink() {
    return '<a href="#" onclick="window.electronAPI.openUrl(\'https://gamebanana.com/games/6498\'); return false;" style="color: var(--primary-color); text-decoration: none; font-weight: 500;">GameBanana</a>';
  }

  setupIntersectionObserver() {
    this.intersectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          const modItem = entry.target as HTMLElement;

          if (modItem.dataset.processed === 'true') {
            return;
          }

          if (entry.isIntersecting) {
            modItem.classList.add('mod-item-visible');
            modItem.dataset.processed = 'true';

            this.intersectionObserver!.unobserve(modItem);
          }
        });
      },
      {
        root: null,
        threshold: 0.01,
        rootMargin: '100px',
      },
    );

    this.cardObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const card = entry.target as HTMLElement;
          this.cardObserver!.unobserve(card);
          void this.loadCardDetails(card);
        });
      },
      { root: null, rootMargin: '200px' },
    );
  }

  async loadCardDetails(card: HTMLElement) {
    const modPath = card.dataset.modPath;
    if (!modPath) return;

    const [previewPath, modInfo] = await Promise.all([
      window.electronAPI.getPreviewImage(modPath).catch(() => null),
      window.electronAPI.getModInfo(modPath).catch(() => null),
    ]);

    const thumb = card.querySelector<HTMLElement>('.mod-card-thumb');
    if (previewPath && thumb) {
      const img = document.createElement('img');
      img.src = previewPath;
      img.alt = '';
      const zoomBtn = document.createElement('button');
      zoomBtn.type = 'button';
      zoomBtn.className = 'mod-card-zoom';
      zoomBtn.innerHTML = '<i class="bi bi-arrows-fullscreen"></i>';
      zoomBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        this.modManager.openPreviewZoom(previewPath);
      });
      thumb
        .querySelectorAll(':scope > img, .mod-card-zoom, :scope > .bi-image')
        .forEach((el) => el.remove());
      thumb.prepend(img);
      thumb.appendChild(zoomBtn);
    }

    const meta = card.querySelector<HTMLElement>('.mod-card-meta');
    if (meta) {
      meta.replaceChildren();
      if (modInfo?.category) {
        const category = document.createElement('span');
        category.className = 'mod-card-category';
        category.textContent =
          window.modInfoManager?.getCategoryLabel(modInfo.category) ??
          modInfo.category;
        meta.appendChild(category);
      }
      const details = [
        modInfo?.authors,
        modInfo?.version && `v${modInfo.version}`,
      ]
        .filter(Boolean)
        .join(' · ');
      if (details) {
        const detailsEl = document.createElement('span');
        detailsEl.className = 'mod-card-details';
        detailsEl.textContent = details;
        detailsEl.title = details;
        meta.appendChild(detailsEl);
      }
      if (modInfo?.url) {
        const link = document.createElement('button');
        link.type = 'button';
        link.className = 'mod-card-link';
        link.title = modInfo.url;
        link.innerHTML = '<i class="bi bi-box-arrow-up-right"></i>';
        link.addEventListener('click', (event) => {
          event.stopPropagation();
          window.electronAPI.openUrl(modInfo.url!);
        });
        meta.appendChild(link);
      }
    }

    const description = card.querySelector<HTMLElement>(
      '.mod-card-description',
    );
    if (description) {
      description.textContent =
        modInfo?.description ||
        this.t('tools.modInfo.noDescription', 'No description available');
      description.title = modInfo?.description || '';
    }
  }

  showNonVisibleInstantly() {
    if (!this.modManager || !this.modManager.modListContainer) return;

    const allModItems =
      this.modManager.modListContainer.querySelectorAll<HTMLElement>(
        '.mod-item',
      );

    allModItems.forEach((modItem) => {
      if (modItem.dataset.processed !== 'true') {
        modItem.classList.add('mod-item-instant');
        modItem.dataset.processed = 'true';

        if (this.intersectionObserver) {
          this.intersectionObserver.unobserve(modItem);
        }
      }
    });
  }

  syncGridDetail(force = false) {
    const container = this.modManager.modListContainer;
    const selected = this.modManager.getCurrentSelectedMods();
    const mod = selected.length === 1 ? selected[0] : null;
    const card =
      container && mod && this.modManager.viewMode === 'grid'
        ? container.querySelector<HTMLElement>(
            `.mod-card[data-mod-id="${CSS.escape(mod.id)}"]`,
          )
        : null;

    if (!container || !mod || !card || card.style.display === 'none') {
      this.gridDetail?.remove();
      return;
    }

    if (!this.gridDetailObserver) {
      this.gridDetailObserver = new ResizeObserver(([entry]) => {
        if (entry.contentRect.width === this.gridDetailWidth) return;
        this.gridDetailWidth = entry.contentRect.width;
        this.syncGridDetail();
      });
    }
    this.gridDetailObserver.disconnect();
    this.gridDetailObserver.observe(container);

    const cards = Array.from(
      container.querySelectorAll<HTMLElement>('.mod-card'),
    ).filter((item) => item.style.display !== 'none');
    const columns = Math.max(
      1,
      getComputedStyle(container).gridTemplateColumns.split(' ').length,
    );
    const index = cards.indexOf(card);
    const rowEnd =
      cards[
        Math.min(index - (index % columns) + columns - 1, cards.length - 1)
      ];

    if (!this.gridDetail) {
      this.gridDetail = document.createElement('section');
      this.gridDetail.className = 'mod-grid-detail';
    }
    const detail = this.gridDetail;
    const moved = rowEnd.nextElementSibling !== detail;
    if (moved) rowEnd.after(detail);

    const cardRect = card.getBoundingClientRect();
    const detailRect = detail.getBoundingClientRect();
    detail.style.setProperty(
      '--caret-x',
      `${cardRect.left + cardRect.width / 2 - detailRect.left}px`,
    );

    if (force || detail.dataset.modPath !== mod.path) {
      detail.dataset.modPath = mod.path;
      void this.fillGridDetail(detail, mod);
    }

    if (moved) detail.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  async fillGridDetail(detail: HTMLElement, mod) {
    const [previewPath, modInfo] = await Promise.all([
      window.electronAPI.getPreviewImage(mod.path).catch(() => null),
      window.electronAPI.getModInfo(mod.path).catch(() => null),
    ]);
    if (detail.dataset.modPath !== mod.path) return;

    const el = (tag: string, className = '', text = '') => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text) node.textContent = text;
      return node;
    };

    const media = el('div', 'mod-grid-detail-media');
    if (previewPath) {
      const img = el('img') as HTMLImageElement;
      img.src = previewPath;
      img.alt = mod.name;
      media.appendChild(img);
      media.classList.add('has-image');
      media.title = this.t('tools.modInfo.zoom', 'Click to enlarge');
      media.addEventListener('click', () =>
        this.modManager.openPreviewZoom(previewPath),
      );
    } else {
      media.innerHTML = '<i class="bi bi-image" aria-hidden="true"></i>';
    }

    const body = el('div', 'mod-grid-detail-body');

    const header = el('header', 'mod-grid-detail-header');
    const status = mod.status || 'active';
    header.append(
      el('h3', 'mod-grid-detail-title', modInfo?.display_name || mod.name),
      el(
        'span',
        `mod-grid-detail-status is-${status}`,
        this.t(`tools.status.${status}`, status),
      ),
    );
    const closeBtn = el('button', 'mod-grid-detail-close') as HTMLButtonElement;
    closeBtn.type = 'button';
    closeBtn.title = this.t('common.close', 'Close');
    closeBtn.setAttribute('aria-label', closeBtn.title);
    closeBtn.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';
    closeBtn.addEventListener('click', () => this.modManager.clearSelection());
    header.appendChild(closeBtn);

    const facts = el('dl', 'mod-grid-detail-facts');
    const addFact = (
      labelKey: string,
      fallback: string,
      value: Node | string,
    ) => {
      const dd = el('dd');
      dd.append(value);
      facts.append(el('dt', '', this.t(labelKey, fallback)), dd);
    };
    if (modInfo?.authors) {
      addFact('tools.modInfo.authors', 'Authors', modInfo.authors);
    }
    if (modInfo?.version) {
      addFact('tools.modInfo.version', 'Version', modInfo.version);
    }
    if (modInfo?.category) {
      addFact(
        'tools.modInfo.category',
        'Category',
        el(
          'span',
          'mod-card-category',
          window.modInfoManager?.getCategoryLabel(modInfo.category) ??
            modInfo.category,
        ),
      );
    }
    if (mod.size) addFact('tools.modInfo.size', 'Size', mod.size);
    if (modInfo?.url) {
      const link = el(
        'a',
        'mod-grid-detail-link',
        modInfo.url,
      ) as HTMLAnchorElement;
      link.href = '#';
      link.addEventListener('click', (event) => {
        event.preventDefault();
        window.electronAPI.openUrl(modInfo.url!);
      });
      addFact('tools.modInfo.url', 'URL', link);
    }
    if (mod.hash && window.settingsManager?.settings?.devShowModHash) {
      addFact('tools.modInfo.hash', 'Hash', `#${mod.hash}`);
    }

    const description = el(
      'p',
      'mod-grid-detail-description',
      modInfo?.description ||
        this.t('tools.modInfo.noDescription', 'No description available'),
    );
    if (!modInfo?.description) description.classList.add('is-empty');

    const actions = el('div', 'mod-grid-detail-actions');
    const addAction = (icon: string, label: string, onClick: () => void) => {
      const btn = el('button', 'input-btn') as HTMLButtonElement;
      btn.type = 'button';
      btn.innerHTML = `<i class="bi ${icon}" aria-hidden="true"></i>`;
      btn.appendChild(el('span', '', label));
      btn.addEventListener('click', onClick);
      actions.appendChild(btn);
    };
    const operations = this.modManager.operations;
    addAction(
      mod.status === 'disabled' ? 'bi-toggle-off' : 'bi-toggle-on',
      mod.status === 'disabled'
        ? this.t('contextMenu.enable', 'Enable')
        : this.t('contextMenu.disable', 'Disable'),
      () => void operations?.toggleModStatus(mod),
    );
    addAction(
      'bi-pencil-square',
      this.t('contextMenu.editInfo', 'Edit Info'),
      () => window.modInfoEditor?.openEditor(mod.path, modInfo),
    );
    addAction(
      'bi-folder2-open',
      this.t('contextMenu.openFolder', 'Open Folder'),
      () => void operations?.openModFolder(mod),
    );

    body.append(header);
    if (facts.childElementCount) body.append(facts);
    body.append(description, actions);
    detail.replaceChildren(media, body);
  }

  renderModItem(mod, index) {
    const modItem = document.createElement('div');
    modItem.classList.add('mod-item');
    modItem.dataset.modId = mod.id;

    const isStagesLayoutMod =
      typeof mod.name === 'string' &&
      mod.name.trim().toLowerCase() === 'stages layout';
    const isCharacterCssLayoutMod =
      typeof mod.name === 'string' &&
      mod.name.trim().toLowerCase() === 'character css layout';

    if (isStagesLayoutMod) {
      modItem.classList.add('mod-special-stage-layout');
    }
    if (isCharacterCssLayoutMod) {
      modItem.classList.add('mod-special-character-css-layout');
    }

    modItem.dataset.processed = 'false';

    modItem.style.setProperty('--mod-index', index);

    if (mod.status) {
      modItem.classList.add('mod-' + mod.status);
    }

    const statusIcon = document.createElement('div');
    statusIcon.classList.add('mod-status-icon');

    let svgHTML = '';
    if (mod.status === 'conflict') {
      svgHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none">
<circle cx="10" cy="10" r="9" fill="#FFC107" stroke="#FFA000" stroke-width="2"/>
<path d="M10 6V11M10 14H10.01" stroke="white" stroke-width="2" stroke-linecap="round"/>
</svg>`;
    } else if (mod.status === 'active') {
      svgHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none">
<circle cx="10" cy="10" r="9" fill="#4CAF50" stroke="#388E3C" stroke-width="2"/>
<path d="M6 10L9 13L14 7" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
    } else if (mod.status === 'disabled') {
      svgHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none">
<circle cx="10" cy="10" r="9" fill="#F44336" stroke="#D32F2F" stroke-width="2"/>
<path d="M7 7L13 13M13 7L7 13" stroke="white" stroke-width="2" stroke-linecap="round"/>
</svg>`;
    }
    statusIcon.innerHTML = svgHTML;

    const textContainer = document.createElement('div');
    textContainer.style.display = 'flex';
    textContainer.style.flexDirection = 'column';

    const modName = document.createElement('span');
    modName.classList.add('mod-name');
    modName.textContent = mod.name || 'Unknown Mod';

    textContainer.appendChild(modName);

    if (this.modManager.sortOrder === 'size-desc') {
      const modSize = document.createElement('span');
      modSize.className = 'mod-size';
      if (mod.sizeBytes === undefined) {
        const spinner = document.createElement('i');
        spinner.className = 'bi bi-arrow-repeat spin';
        spinner.setAttribute('aria-hidden', 'true');
        modSize.appendChild(spinner);
      } else {
        modSize.textContent = mod.size;
      }
      textContainer.appendChild(modSize);
    }

    if (isStagesLayoutMod) {
      const badge = document.createElement('span');
      badge.className = 'mod-special-badge';
      badge.textContent = window.i18n?.t('stages.modBadge') || 'Stages Layout';
      textContainer.appendChild(badge);
    }

    if (isCharacterCssLayoutMod) {
      const badge = document.createElement('span');
      badge.className = 'mod-special-badge mod-special-css-badge';
      badge.textContent = 'CSS';
      textContainer.appendChild(badge);
    }

    if (mod.hash && window.settingsManager?.settings?.devShowModHash) {
      const modHash = document.createElement('span');
      modHash.style.fontSize = '11px';
      modHash.style.color = 'var(--text-muted)';
      modHash.textContent = '#' + mod.hash;
      textContainer.appendChild(modHash);
    }

    if (this.modManager.viewMode === 'grid') {
      modItem.classList.add('mod-card');
      textContainer.className = 'mod-card-body';
      modItem.dataset.modPath = mod.path;

      const thumb = document.createElement('div');
      thumb.className = 'mod-card-thumb';
      thumb.innerHTML = '<i class="bi bi-image" aria-hidden="true"></i>';
      modItem.appendChild(thumb);

      const meta = document.createElement('div');
      meta.className = 'mod-card-meta';
      textContainer.appendChild(meta);

      const description = document.createElement('span');
      description.className = 'mod-card-description';
      textContainer.appendChild(description);

      this.cardObserver?.observe(modItem);
      thumb.appendChild(statusIcon);
    } else {
      modItem.appendChild(statusIcon);
    }

    modItem.appendChild(textContainer);

    modItem.addEventListener('selectstart', (event: Event) => {
      event.preventDefault();
    });

    modItem.addEventListener('click', (event: MouseEvent) =>
      this.modManager.selectMod(mod.id, {
        multi: event.ctrlKey || event.metaKey,
        range: event.shiftKey,
      }),
    );
    modItem.addEventListener('contextmenu', (e) => {
      if (this.modManager.contextMenuHandler) {
        this.modManager.contextMenuHandler.showContextMenu(e, mod);
      }
    });

    if (this.intersectionObserver) {
      this.intersectionObserver.observe(modItem);
    }

    return modItem;
  }

  renderModList(
    mods,
    container: HTMLElement,
    searchQuery = '',
    categoryFilter = '',
    characterModPaths: Set<string> | null = null,
  ) {
    if (!container) {
      console.warn('Mod list container not found');
      return;
    }

    const existingProcessedStates = new Map();
    const existingItems = container.querySelectorAll<HTMLElement>('.mod-item');
    existingItems.forEach((item) => {
      const modId = item.dataset.modId;
      const processed = item.dataset.processed;
      if (modId && processed === 'true') {
        existingProcessedStates.set(modId, true);
      }
    });

    container.replaceChildren();

    if (mods.length === 0) {
      const gameBananaLink = this.gameBananaLink();
      container.innerHTML =
        '<div class="no-results-message" style="color: var(--text-muted); text-align: center; padding: 30px 20px; display: flex; flex-direction: column; align-items: center; gap: 12px;">' +
        '<i class="bi bi-folder-x" style="font-size: 32px; opacity: 0.5;"></i>' +
        `<span>${this.t('tools.noModsAvailable', 'No mods available.')}</span>` +
        `<span style="font-size: 13px;">${this.t('tools.downloadOnGameBanana', `Go download some on ${gameBananaLink}!`, { site: gameBananaLink })}</span>` +
        '</div>';
      return;
    }

    let filteredMods = mods;

    if (searchQuery) {
      filteredMods = filteredMods.filter((mod) =>
        mod.name.toLowerCase().includes(searchQuery.toLowerCase()),
      );
    }

    if (categoryFilter) {
      filteredMods = filteredMods.filter((mod) => {
        if (!mod.category) return false;
        const modCategory = mod.category.toLowerCase();
        const filterCategory = categoryFilter.toLowerCase();

        if (filterCategory === 'fighter') {
          return modCategory === 'fighter' || modCategory === 'skins';
        }

        return modCategory === filterCategory;
      });
    }

    if (characterModPaths) {
      filteredMods = filteredMods.filter((mod) =>
        characterModPaths.has(mod.path),
      );
    }

    if (filteredMods.length === 0) {
      const gameBananaLink = this.gameBananaLink();
      container.innerHTML =
        '<div class="no-results-message" style="color: var(--text-muted); text-align: center; padding: 30px 20px; display: flex; flex-direction: column; align-items: center; gap: 12px;">' +
        '<i class="bi bi-search" style="font-size: 32px; opacity: 0.5;"></i>' +
        `<span>${this.t('tools.noModsForFilter', 'No mods found for this search/filter.')}</span>` +
        `<span style="font-size: 13px;">${this.t('tools.checkGameBanana', `Looking for something new? Check ${gameBananaLink}!`, { site: gameBananaLink })}</span>` +
        '</div>';
      return;
    }

    if (this.intersectionObserver) {
      this.intersectionObserver.disconnect();
    }
    this.cardObserver?.disconnect();
    this.setupIntersectionObserver();

    filteredMods.forEach((mod, index) => {
      const modItem = this.renderModItem(mod, index);

      if (existingProcessedStates.has(mod.id)) {
        modItem.dataset.processed = 'true';
        modItem.classList.add('mod-item-instant');
      }

      container.appendChild(modItem);
    });

    setTimeout(() => {
      this.showNonVisibleInstantly();
    }, 300);

    setTimeout(() => {
      this.showNonVisibleInstantly();
    }, 800);
  }

  updateVisibility(
    mods,
    container: HTMLElement,
    searchQuery = '',
    categoryFilter = '',
    characterModPaths: Set<string> | null = null,
  ) {
    if (!container) return;

    const allModItems = container.querySelectorAll<HTMLElement>('.mod-item');

    if (allModItems.length === 0) {
      return false;
    }

    if (allModItems.length < mods.length) {
      return false;
    }

    let visibleCount = 0;

    allModItems.forEach((item) => {
      const modId = item.dataset.modId;
      const mod = mods.find((m) => m.id === modId);

      if (!mod) {
        item.style.display = 'none';
        return;
      }

      const matchesSearch =
        !searchQuery ||
        mod.name.toLowerCase().includes(searchQuery.toLowerCase());

      let matchesCategory = !categoryFilter;
      if (categoryFilter && mod.category) {
        const modCategory = mod.category.toLowerCase();
        const filterCategory = categoryFilter.toLowerCase();

        if (filterCategory === 'fighter') {
          matchesCategory =
            modCategory === 'fighter' || modCategory === 'skins';
        } else {
          matchesCategory = modCategory === filterCategory;
        }
      }

      const matchesCharacter =
        !characterModPaths || characterModPaths.has(mod.path);

      if (matchesSearch && matchesCategory && matchesCharacter) {
        item.style.display = '';
        visibleCount++;

        if (item.dataset.processed !== 'true' && this.intersectionObserver) {
          this.intersectionObserver.observe(item);
        }
      } else {
        item.style.display = 'none';
      }
    });

    const existingMessage = container.querySelector<HTMLElement>(
      '.no-results-message',
    );
    if (visibleCount === 0 && !existingMessage) {
      const message = document.createElement('div');
      message.className = 'no-results-message';
      message.style.cssText =
        'color: var(--text-muted); text-align: center; padding: 30px 20px; display: flex; flex-direction: column; align-items: center; gap: 12px;';
      message.innerHTML =
        '<i class="bi bi-search" style="font-size: 32px; opacity: 0.5;"></i>' +
        '<span>No mods found.</span>' +
        '<span style="font-size: 13px;">Looking for something new? Check <a href="#" onclick="window.electronAPI.openUrl(\'https://gamebanana.com/games/6498\'); return false;" style="color: var(--primary-color); text-decoration: none; font-weight: 500;">GameBanana</a>!</span>';
      container.appendChild(message);
    } else if (visibleCount > 0 && existingMessage) {
      existingMessage.remove();
    }

    return true;
  }
}

if (typeof window !== 'undefined') {
  window.ModListRenderer = ModListRenderer;
}

export { type ModListRenderer };
