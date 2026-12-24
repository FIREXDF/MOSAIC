const tabConfigs = {
  tools: 'tabs/tools.html',
  plugins: 'tabs/plugins.html',
  characters: 'tabs/characters.html',
  downloads: 'tabs/downloads.html',
  gamebanana: 'tabs/gamebanana.html',
  settings: 'tabs/settings.html',
  news: 'tabs/news.html',
  fightplanner: 'tabs/fightplanner.html',
};

const filterDocumentListeners = new Map<string, (e: Event) => void>();
let modSortOrderDocumentListener: ((e: Event) => void) | null = null;

function setupModFilterSelect(
  selector: string,
  onSelect: (value: string) => void,
  onOpen?: () => void,
) {
  const original = document.querySelector<HTMLElement>(selector);
  if (!original) return;

  const filter = original.cloneNode(true) as HTMLElement;
  original.parentNode!.replaceChild(filter, original);

  const selectedValue = filter.querySelector<HTMLElement>('.selected-value');

  filter
    .querySelector<HTMLElement>('.custom-select-trigger')
    ?.addEventListener('click', (e) => {
      e.stopPropagation();
      filter.classList.toggle('open');
      if (filter.classList.contains('open')) onOpen?.();
    });

  const previousListener = filterDocumentListeners.get(selector);
  if (previousListener) {
    document.removeEventListener('click', previousListener);
  }
  const documentListener = (e: Event) => {
    if (!filter.contains(e.target as HTMLElement)) {
      filter.classList.remove('open');
    }
  };
  filterDocumentListeners.set(selector, documentListener);
  document.addEventListener('click', documentListener);

  filter
    .querySelector<HTMLElement>('.custom-select-dropdown')
    ?.addEventListener('click', (e) => {
      const option = (e.target as HTMLElement).closest<HTMLElement>(
        '.custom-select-option',
      );
      if (!option || option.dataset.loading !== undefined) return;

      if (selectedValue) {
        selectedValue.textContent =
          option.querySelector<HTMLElement>('span')!.textContent;
      }
      const icon = option
        .querySelector('i, img')!
        .cloneNode(true) as HTMLElement;
      icon.classList.add('selected-icon');
      filter.querySelector('.selected-icon')!.replaceWith(icon);

      filter
        .querySelectorAll('.custom-select-option')
        .forEach((opt) => opt.classList.remove('active'));
      option.classList.add('active');

      filter.classList.remove('open');
      onSelect(option.dataset.value || '');
    });
}

function getToastSettingsLabel() {
  return window.i18n?.t?.('toasts.settings') || 'Settings';
}

function navigateToEmulatorSettings() {
  const settingsTab = document.querySelector<HTMLElement>(
    '[data-tab="settings"]',
  );
  if (settingsTab) {
    settingsTab.click();
  }

  setTimeout(() => {
    window.settingsManager?.switchSettingsTab?.('emulator');
  }, 100);
}

async function isRealHardwareMode() {
  if (!window.settingsManager) {
    return false;
  }

  await window.settingsManager.readyPromise;
  return window.settingsManager.getAppRunMode?.() === 'hardware';
}

function updatePlayActionButtonForMode(btn: HTMLButtonElement) {
  isRealHardwareMode()
    .then((isHardwareMode) => {
      const icon = btn.querySelector<HTMLElement>('i');
      if (isHardwareMode) {
        btn.title =
          window.i18n?.t?.('downloads.sendToSwitch') || 'Send To Switch';
        btn.setAttribute('aria-label', btn.title);
        btn.dataset.i18n = 'downloads.sendToSwitch';
        if (icon) {
          icon.className = 'bi bi-device-hdd';
        }
      } else {
        btn.title = window.i18n?.t?.('tools.actionPlay') || 'Play';
        btn.setAttribute('aria-label', btn.title);
        btn.dataset.i18n = 'tools.actionPlay';
        if (icon) {
          icon.className = 'bi bi-play-fill';
        }
      }
    })
    .catch((error) => {
      console.warn('Failed to update play action button mode:', error);
    });
}

function initializeTabFeatures(tabName) {
  if (tabName === 'tools') {
    const searchInput =
      document.querySelector<HTMLInputElement>('#search-mods-input');
    const savedSearchValue = searchInput ? searchInput.value : '';

    if (searchInput) {
      const newSearchInput = searchInput.cloneNode(true);
      searchInput.parentNode!.replaceChild(newSearchInput, searchInput);

      const finalSearchInput =
        document.querySelector<HTMLInputElement>('#search-mods-input');

      if (finalSearchInput) {
        finalSearchInput.addEventListener('input', (e) => {
          const value = finalSearchInput.value;
          if (window.modManager) {
            window.modManager.filterMods(value);
          }
        });

        finalSearchInput.addEventListener('paste', (e) => {
          setTimeout(() => {
            const value = finalSearchInput.value;
            if (window.modManager) {
              window.modManager.filterMods(value);
            }
          }, 10);
        });
      }
    }

    const refreshBtn = document.querySelector<HTMLElement>('#refresh-mods-btn');
    if (refreshBtn) {
      const newRefreshBtn = refreshBtn.cloneNode(true);
      refreshBtn.parentNode!.replaceChild(newRefreshBtn, refreshBtn);

      newRefreshBtn.addEventListener('click', () => {
        if (window.modManager) {
          window.modManager.fetchMods();
        }
      });
    }

    window.settingsManager?.librarySettings.initializeModsLibrarySwitcher();

    const smartRenameBtn =
      document.querySelector<HTMLElement>('#smart-rename-btn');
    if (smartRenameBtn) {
      const newSmartRenameBtn = smartRenameBtn.cloneNode(true);
      smartRenameBtn.parentNode!.replaceChild(
        newSmartRenameBtn,
        smartRenameBtn,
      );

      newSmartRenameBtn.addEventListener('click', () => {
        if (window.smartRenameManager) {
          window.smartRenameManager.openSelectModal();
        }
      });
    }

    const createFppBtn = document.querySelector<HTMLElement>('#create-fpp-btn');
    if (createFppBtn) {
      const newCreateFppBtn = createFppBtn.cloneNode(true);
      createFppBtn.parentNode!.replaceChild(newCreateFppBtn, createFppBtn);

      newCreateFppBtn.addEventListener('click', () => {
        if (window.fppManager) {
          window.fppManager.openCreateModal();
        }
      });
    }

    const openFolderBtn =
      document.querySelector<HTMLElement>('#open-folder-btn');
    if (openFolderBtn) {
      const newOpenFolderBtn = openFolderBtn.cloneNode(true);
      openFolderBtn.parentNode!.replaceChild(newOpenFolderBtn, openFolderBtn);

      newOpenFolderBtn.addEventListener('click', () => {
        if (window.modManager) {
          window.modManager.openSelectedModFolder();
        }
      });
    }

    const editInfoBtn = document.querySelector<HTMLElement>('#edit-info-btn');
    if (editInfoBtn && window.modInfoEditor) {
      editInfoBtn.addEventListener('click', () => {
        window.modInfoEditor.handleClick();
      });
    }

    const actionButtons =
      document.querySelectorAll<HTMLButtonElement>('.action-btn');

    actionButtons.forEach((btn) => {
      const title = btn.getAttribute('title');
      const action = btn.dataset.action;

      if (
        (action === 'add-mod' || title === 'Add') &&
        !btn.dataset.listenerAttached
      ) {
        btn.dataset.listenerAttached = 'true';
        btn.addEventListener('click', async () => {
          try {
            if (!window.electronAPI || !window.electronAPI.selectModFile) {
              console.error('electronAPI.selectModFile not available');
              if (window.toastManager) {
                window.toastManager.error('toasts.functionNotAvailable');
              }
              return;
            }

            const result = await window.electronAPI.selectModFile();

            if (!result.success && result.canceled) {
              return;
            }

            if (!result.success) {
              if (window.toastManager) {
                window.toastManager.error(
                  result.error || 'Failed to select file',
                );
              }
              return;
            }

            const modsPath =
              window.settingsManager?.getModsPath?.() ||
              ((await window.electronAPI.store.get('modsPath')) as
                | string
                | null);

            if (!modsPath) {
              if (window.toastManager) {
                window.toastManager.error('toasts.modsFolderNotConfigured');
              }
              return;
            }

            if (window.toastManager) {
              window.toastManager.info('toasts.installingMod');
            }

            const installResult = await window.downloadManager.installLocalMod(
              result.filePath,
              modsPath,
            );

            if (installResult && installResult.success) {
              if (window.toastManager) {
                window.toastManager.success(
                  'toasts.modInstalledSuccessfully',
                  5000,
                  {
                    name: installResult.resultingMods
                      .map((resultingMod) => resultingMod.modName)
                      .join(', '),

                    plural: installResult.resultingMods.length > 1 ? 's' : '',
                  },
                );
              }
              window.modalManager?.showTextFileNotice(
                installResult.resultingMods.flatMap((mod) =>
                  (mod.textFiles || []).map((relativePath) => ({
                    modName: mod.modName,
                    modPath: mod.modPath,
                    relativePath,
                  })),
                ),
              );
              setTimeout(() => {
                if (window.modManager) {
                  window.modManager.fetchMods();
                }
              }, 500);
            } else {
              if (window.toastManager) {
                window.toastManager.error('toasts.installationError', 3000, {
                  error: installResult?.error || 'Unknown error',
                });
              }
            }
          } catch (error) {
            console.error('Error installing mod:', error);
            if (window.toastManager) {
              window.toastManager.error('toasts.errorInstallingMod', 3000, {
                error: error.message,
              });
            }
          }
        });
      }

      if (action === 'launch-emulator' || title === 'Play') {
        updatePlayActionButtonForMode(btn);
      }

      if (
        (action === 'launch-emulator' || title === 'Play') &&
        !btn.dataset.listenerAttached
      ) {
        btn.dataset.listenerAttached = 'true';
        btn.addEventListener('click', async () => {
          try {
            if (!window.settingsManager) {
              if (window.toastManager) {
                window.toastManager.error('toasts.settingsManagerNotAvailable');
              }
              return;
            }

            await window.settingsManager.readyPromise;

            if (await isRealHardwareMode()) {
              if (window.downloadManager?.sendToSwitch) {
                await window.downloadManager.sendToSwitch();
              } else if (window.toastManager) {
                window.toastManager.error('toasts.functionNotAvailable');
              }
              return;
            }

            const emulatorType = window.settingsManager.getEmulatorType();
            const emulatorPath = window.settingsManager.getEmulatorPath();
            const gamePath = window.settingsManager.getGamePath();
            const fullscreen = window.settingsManager.getEmulatorFullscreen();

            if (!emulatorPath || !gamePath) {
              if (window.toastManager) {
                window.toastManager.warning(
                  'toasts.configureEmulatorPaths',
                  6000,
                  {},
                  {
                    actionButton: {
                      text: getToastSettingsLabel(),
                      onClick: navigateToEmulatorSettings,
                    },
                  },
                );
              }
              return;
            }

            if (window.toastManager) {
              window.toastManager.info('toasts.launchingEmulator');
            }

            const result = await window.electronAPI.launchEmulator(
              emulatorType,
              emulatorPath,
              gamePath,
              fullscreen,
            );

            if (result.success) {
              if (window.toastManager) {
                window.toastManager.success(
                  'toasts.emulatorLaunchedSuccessfully',
                );
              }
            } else if (result.error === 'emulator_already_running') {
              if (window.toastManager) {
                window.toastManager.warning(
                  'toasts.emulatorAlreadyRunning',
                  5000,
                  {},
                  {
                    actionButton: {
                      text:
                        window.i18n?.t('toasts.rerunAnyway') || 'Rerun anyway',
                      onClick: async () => {
                        const forceResult =
                          await window.electronAPI.launchEmulator(
                            emulatorType,
                            emulatorPath,
                            gamePath,
                            fullscreen,
                            true,
                          );
                        if (forceResult.success && window.toastManager) {
                          window.toastManager.success(
                            'toasts.emulatorLaunchedSuccessfully',
                          );
                        }
                      },
                    },
                  },
                );
              }
            } else {
              if (window.toastManager) {
                window.toastManager.error(
                  'toasts.failedToLaunchEmulator',
                  3000,
                  { error: result.error },
                );
              }
            }
          } catch (error) {
            console.error('Error launching emulator:', error);
            if (window.toastManager) {
              window.toastManager.error('toasts.genericError', 3000, {
                error: error.message,
              });
            }
          }
        });
      }
    });

    setupModFilterSelect('#category-filter', (value) =>
      window.modManager?.filterByCategory(value),
    );
    window.modManager?.syncCategoryFilterOptions();

    setupModFilterSelect(
      '#character-filter',
      (value) => window.modManager?.filterByCharacter(value),
      () => {
        const searchInput = document.querySelector<HTMLInputElement>(
          '#character-filter .custom-select-search input',
        );
        if (searchInput) {
          searchInput.value = '';
          searchInput.focus();
        }
        void window.modManager?.syncCharacterFilterOptions();
      },
    );
    document
      .querySelector('#character-filter .custom-select-search input')
      ?.addEventListener('input', () =>
        window.modManager?.searchCharacterFilterOptions(),
      );

    const modSortOrder = document.querySelector<HTMLElement>('#mod-sort-order');
    if (modSortOrder) {
      const newModSortOrder = modSortOrder.cloneNode(true);
      modSortOrder.parentNode!.replaceChild(newModSortOrder, modSortOrder);

      const finalModSortOrder =
        document.querySelector<HTMLElement>('#mod-sort-order');
      if (finalModSortOrder) {
        const trigger = finalModSortOrder.querySelector<HTMLElement>(
          '.custom-select-trigger',
        );
        const options = finalModSortOrder.querySelectorAll<HTMLElement>(
          '.custom-select-option',
        );
        const selectedValue =
          finalModSortOrder.querySelector<HTMLElement>('.selected-value');
        const currentOrder = window.modManager?.sortOrder || 'name-asc';
        const currentOption =
          Array.from(options).find(
            (option) => option.dataset.value === currentOrder,
          ) || options[0];

        if (currentOption) {
          options.forEach((option) => option.classList.remove('active'));
          currentOption.classList.add('active');

          const currentText =
            currentOption.querySelector<HTMLElement>('span')?.textContent;
          if (selectedValue && currentText) {
            selectedValue.textContent = currentText;
          }
          finalModSortOrder.querySelector('.selected-icon')!.className =
            `${currentOption.querySelector('i')!.className} selected-icon`;
        }

        if (trigger) {
          trigger.addEventListener('click', (e) => {
            e.stopPropagation();
            finalModSortOrder.classList.toggle('open');
          });
        }

        if (modSortOrderDocumentListener) {
          document.removeEventListener('click', modSortOrderDocumentListener);
        }

        modSortOrderDocumentListener = (e) => {
          const target = e.target as HTMLElement;

          if (!finalModSortOrder.contains(target)) {
            finalModSortOrder.classList.remove('open');
          }
        };
        document.addEventListener('click', modSortOrderDocumentListener);

        options.forEach((option) => {
          option.addEventListener('click', () => {
            const value = option.dataset.value || 'name-asc';
            const text = option.querySelector<HTMLElement>('span')!.textContent;

            if (selectedValue) {
              selectedValue.textContent = text;
            }
            finalModSortOrder.querySelector('.selected-icon')!.className =
              `${option.querySelector('i')!.className} selected-icon`;

            options.forEach((opt) => opt.classList.remove('active'));
            option.classList.add('active');

            finalModSortOrder.classList.remove('open');

            if (window.modManager) {
              window.modManager.sortModsBy(value);
            }
          });
        });
      }
    }

    if (window.resizeHandler) {
      window.resizeHandler.setupResizeHandlers();
    }

    if (window.modManager) {
      window.modManager.reinitialize();
    }

    if (window.modProfileManager) {
      window.modProfileManager.bindControls();
      window.modProfileManager.render();
    }

    if (window.i18n) {
      window.i18n.updateDOM();
    }

    if (window.modManager) {
      const currentInput =
        document.querySelector<HTMLInputElement>('#search-mods-input');
      const currentValue = currentInput ? currentInput.value : '';

      window.modManager.searchQuery = currentValue.toLowerCase();

      if (currentValue) {
        setTimeout(() => {
          if (window.modManager) {
            window.modManager.updateVisibility();
          }
        }, 100);
      }
    }
  }

  if (tabName === 'plugins') {
    if (window.pluginManager) {
      window.pluginManager.reinitialize();
    }

    if (window.pluginManager) {
      window.pluginManager.fetchPlugins();
    }

    if (window.i18n) {
      window.i18n.updateDOM();
    }
  }

  if (tabName === 'gamebanana') {
    void window.marketplaceDiscover?.initialize();
    window.i18n?.updateDOM();
  }

  if (tabName === 'settings' && window.settingsManager) {
    window.settingsManager.readyPromise.then(() => {
      window.settingsManager.setupEventListeners();

      if (window.i18n) {
        window.i18n.updateDOM();
      }
    });
  }

  if (tabName === 'news') {
    window.newsManager.initialize();
  }

  if (tabName === 'fightplanner') {
    if (window.fightPlannerManager) {
      window.fightPlannerManager.initialize();
    }

    if (window.i18n) {
      window.i18n.updateDOM();
    }
  }

  if (tabName === 'characters') {
    if (window.charactersManager) {
      window.charactersManager.initialize();
    }

    const refreshBtn = document.querySelector<HTMLElement>(
      '#refresh-characters-btn',
    );

    if (refreshBtn) {
      const newRefreshBtn = refreshBtn.cloneNode(true);
      refreshBtn.parentNode!.replaceChild(newRefreshBtn, refreshBtn);

      newRefreshBtn.addEventListener('click', () => {
        if (window.charactersManager) {
          window.charactersManager.refresh();
        }
      });
    }

    if (window.i18n) {
      window.i18n.updateDOM();
    }
  }

  if (tabName === 'downloads') {
    if (window.downloadManager) {
      window.downloadManager.initialize();
    }

    if (window.i18n) {
      window.i18n.updateDOM();
    }
  }
}

async function loadTabContent(tabName) {
  const tabElement = document.querySelector<HTMLElement>(`#tab-${tabName}`);
  if (!tabElement) {
    console.warn(`Tab element not found: tab-${tabName}`);
    return;
  }

  if (tabElement.dataset.loaded === 'true') {
    if (window.settingsManager) {
      const currentTheme = window.settingsManager.settings.theme || 'dark';
      window.settingsManager.applyTheme(currentTheme);
    }
    if (window.i18n) {
      window.i18n.updateDOM();
    }
    initializeTabFeatures(tabName);
    return;
  }

  const htmlFile = tabConfigs[tabName];
  if (!htmlFile) {
    console.warn(`No HTML file configured for tab: ${tabName}`);
    return;
  }

  try {
    const response = await fetch(htmlFile);
    const html = await response.text();
    tabElement.innerHTML = html;
    tabElement.dataset.loaded = 'true';

    await new Promise((resolve) => setTimeout(resolve, 50));

    if (window.settingsManager) {
      const currentTheme = window.settingsManager.settings.theme || 'dark';
      window.settingsManager.applyTheme(currentTheme);
    }

    if (window.i18n) {
      window.i18n.updateDOM();
    }

    initializeTabFeatures(tabName);
  } catch (error) {
    console.error(`Error loading tab ${tabName}:`, error);
    tabElement.innerHTML = `
            <div class="content-box">
                <h2>Error</h2>
                <p>Could not load content for ${tabName}</p>
            </div>
        `;
  }
}

async function initializeTabs() {
  await loadTabContent('tools');
}

window.addEventListener('localeChanged', () => {
  if (window.i18n) {
    window.i18n.updateDOM();
  }
});

window.tabLoader = {
  loadTabContent,
  initializeTabs,
};
