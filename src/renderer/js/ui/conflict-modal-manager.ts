import { SimpleMod } from '../mods/mod-manager';

interface SelectedConflictFile {
  mod: { name: string; path: string };
  filePath: string;
}

export class ConflictModalManager {
  autoSlotChangeMods: Array<SimpleMod>;
  selectedConflictFiles: Map<string, SelectedConflictFile>;
  ignoreTooltip: HTMLDivElement | null = null;

  constructor() {
    this.autoSlotChangeMods = [];
    this.selectedConflictFiles = new Map();
  }

  t(key: string, params = {}) {
    return window.i18n && window.i18n.t ? window.i18n.t(key, params) : key;
  }

  // Fixed on body so modal overflow does not clip it
  showIgnoreTooltip(anchor: HTMLElement, text: string) {
    if (!this.ignoreTooltip) {
      this.ignoreTooltip = document.createElement('div');
      this.ignoreTooltip.className = 'conflict-ignore-tooltip';
      this.ignoreTooltip.setAttribute('role', 'tooltip');
      document.body.appendChild(this.ignoreTooltip);
    }
    const tooltip = this.ignoreTooltip;
    tooltip.textContent = text;
    tooltip.classList.remove('below');
    tooltip.style.visibility = 'hidden';
    tooltip.classList.add('visible');

    const rect = anchor.getBoundingClientRect();
    const tipRect = tooltip.getBoundingClientRect();
    const margin = 8;
    let top = rect.top - tipRect.height - margin;
    if (top < margin) {
      top = rect.bottom + margin;
      tooltip.classList.add('below');
    }
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(
      margin,
      Math.min(left, window.innerWidth - tipRect.width - margin),
    );
    tooltip.style.top = `${top}px`;
    tooltip.style.left = `${left}px`;
    tooltip.style.visibility = '';
  }

  hideIgnoreTooltip() {
    this.ignoreTooltip?.classList.remove('visible');
  }

  async confirmConflictFileDeletion(
    mod: { name: string; path: string },
    filePath: string,
  ): Promise<boolean> {
    return this.confirmConflictFilesDeletion([mod], filePath);
  }

  async confirmConflictFilesDeletion(
    mods: Array<{ name: string; path: string }>,
    filePath: string,
  ): Promise<boolean> {
    const modNames = mods.map((mod) => mod.name).join(', ');

    if (!window.modalManager?.showCustomModal) {
      return window.confirm(
        this.t('modals.conflict.deleteFileConfirm', {
          filePath,
          modName: modNames,
          count: mods.length,
        }),
      );
    }

    return new Promise((resolve) => {
      let shouldDelete = false;
      let resolved = false;
      const resolveOnce = (value: boolean) => {
        if (resolved) return;
        resolved = true;
        resolve(value);
      };

      const body = document.createElement('div');
      body.className = 'conflict-delete-confirm-body';

      const warning = document.createElement('p');
      warning.className = 'modal-warning';
      warning.textContent =
        mods.length === 1
          ? this.t('modals.conflict.deleteFileWarning', {
              modName: mods[0].name,
            })
          : this.t('modals.conflict.deleteMultipleFilesWarning', {
              count: mods.length,
            });

      const file = document.createElement('div');
      file.className = 'conflict-delete-confirm-file';

      const fileLabel = document.createElement('span');
      fileLabel.className = 'conflict-delete-confirm-file-label';
      fileLabel.textContent = this.t('modals.conflict.deleteFilePathLabel');

      const filePathEl = document.createElement('code');
      filePathEl.textContent = filePath;

      const hint = document.createElement('p');
      hint.className = 'modal-hint';
      hint.textContent = this.t('modals.conflict.deleteFileHint');

      file.appendChild(fileLabel);
      file.appendChild(filePathEl);
      body.appendChild(warning);
      body.appendChild(file);

      if (mods.length > 1) {
        const modList = document.createElement('div');
        modList.className = 'conflict-delete-confirm-file';

        const modListLabel = document.createElement('span');
        modListLabel.className = 'conflict-delete-confirm-file-label';
        modListLabel.textContent = this.t(
          'modals.conflict.deleteFileModsLabel',
        );

        const modNamesList = document.createElement('ul');
        modNamesList.className = 'conflict-delete-confirm-mod-list';

        mods.forEach((selectedMod) => {
          const item = document.createElement('li');
          item.textContent = selectedMod.name;
          modNamesList.appendChild(item);
        });

        modList.appendChild(modListLabel);
        modList.appendChild(modNamesList);
        body.appendChild(modList);
      }

      body.appendChild(hint);

      window.modalManager.showCustomModal({
        id: 'conflict-delete-file-confirm-modal',
        title: this.t('modals.conflict.deleteFileTitle'),
        body,
        size: 'small',
        clickOverlayToClose: false,
        buttons: [
          {
            text: this.t('common.cancel'),
            type: 'cancel',
            onClick: () => {
              shouldDelete = false;
            },
          },
          {
            text: this.t('common.delete'),
            type: 'danger',
            onClick: () => {
              shouldDelete = true;
            },
          },
        ],
        onClose: () => {
          resolveOnce(shouldDelete);
        },
      });
    });
  }

  async confirmSelectedConflictFilesDeletion(
    items: SelectedConflictFile[],
  ): Promise<boolean> {
    if (items.length === 1) {
      return this.confirmConflictFileDeletion(items[0].mod, items[0].filePath);
    }

    if (!window.modalManager?.showCustomModal) {
      return window.confirm(
        this.t('modals.conflict.deleteSelectedConfirm', {
          count: items.length,
        }),
      );
    }

    return new Promise((resolve) => {
      let shouldDelete = false;
      let resolved = false;
      const resolveOnce = (value: boolean) => {
        if (resolved) return;
        resolved = true;
        resolve(value);
      };

      const body = document.createElement('div');
      body.className = 'conflict-delete-confirm-body';

      const warning = document.createElement('p');
      warning.className = 'modal-warning';
      warning.textContent = this.t('modals.conflict.deleteSelectedWarning', {
        count: items.length,
      });

      const fileList = document.createElement('div');
      fileList.className = 'conflict-delete-confirm-file';

      const fileListLabel = document.createElement('span');
      fileListLabel.className = 'conflict-delete-confirm-file-label';
      fileListLabel.textContent = this.t(
        'modals.conflict.deleteSelectedFilesLabel',
      );

      const selectedList = document.createElement('ul');
      selectedList.className = 'conflict-delete-confirm-mod-list';

      items.forEach((item) => {
        const listItem = document.createElement('li');
        listItem.textContent = `${item.mod.name} - ${item.filePath}`;
        selectedList.appendChild(listItem);
      });

      const hint = document.createElement('p');
      hint.className = 'modal-hint';
      hint.textContent = this.t('modals.conflict.deleteFileHint');

      fileList.appendChild(fileListLabel);
      fileList.appendChild(selectedList);
      body.appendChild(warning);
      body.appendChild(fileList);
      body.appendChild(hint);

      window.modalManager.showCustomModal({
        id: 'conflict-delete-file-confirm-modal',
        title: this.t('modals.conflict.deleteFileTitle'),
        body,
        size: 'small',
        clickOverlayToClose: false,
        buttons: [
          {
            text: this.t('common.cancel'),
            type: 'cancel',
            onClick: () => {
              shouldDelete = false;
            },
          },
          {
            text: this.t('common.delete'),
            type: 'danger',
            onClick: () => {
              shouldDelete = true;
            },
          },
        ],
        onClose: () => {
          resolveOnce(shouldDelete);
        },
      });
    });
  }

  async trashConflictFile(
    modPath: string,
    filePath: string,
    state: { permanent?: boolean },
  ) {
    let result = await window.electronAPI.deleteConflictFile(modPath, filePath);
    if (!result.success && result.code === 'TRASH_UNAVAILABLE') {
      state.permanent ??=
        (await window.modalManager?.confirmModWarning(
          'permanentDeleteFile',
          filePath,
        )) ?? false;
      if (state.permanent) {
        result = await window.electronAPI.deleteConflictFile(
          modPath,
          filePath,
          { permanent: true },
        );
      }
    }
    return result;
  }

  getSelectedConflictFileKey(
    mod: { name: string; path: string },
    filePath: string,
  ) {
    return `${mod.path}\u0000${filePath}`;
  }

  setConflictFileSelected(
    mod: { name: string; path: string },
    filePath: string,
    selected: boolean,
  ) {
    const key = this.getSelectedConflictFileKey(mod, filePath);

    if (selected) {
      this.selectedConflictFiles.set(key, { mod, filePath });
    } else {
      this.selectedConflictFiles.delete(key);
    }

    this.updateSelectedConflictFilesFooter();
  }

  updateSelectedConflictFilesFooter() {
    const button = document.querySelector<HTMLButtonElement>(
      '#conflict-delete-selected-footer-btn',
    );
    const label = button?.querySelector('span');
    const selectedCount = this.selectedConflictFiles.size;

    if (!button || !label) return;

    button.hidden = selectedCount === 0;
    label.textContent =
      selectedCount === 0
        ? this.t('modals.conflict.deleteSelectedFiles')
        : this.t('modals.conflict.deleteSelectedFilesCount', {
            count: selectedCount,
          });
  }

  async deleteSelectedConflictFiles() {
    if (!window.electronAPI?.deleteConflictFile || !window.modManager) {
      window.toastManager?.error('toasts.failedToDeleteConflictFile', 5000, {
        error: 'API not available',
      });
      return;
    }

    const selectedItems = Array.from(this.selectedConflictFiles.values());
    if (selectedItems.length === 0) return;

    const confirmed =
      await this.confirmSelectedConflictFilesDeletion(selectedItems);

    if (!confirmed) return;
    const trashState: { permanent?: boolean } = {};

    for (const item of selectedItems) {
      const result = await this.trashConflictFile(
        item.mod.path,
        item.filePath,
        trashState,
      );

      if (!result.success) {
        window.toastManager?.error('toasts.failedToDeleteConflictFile', 5000, {
          error: result.error || 'Unknown error',
        });
        await this.refreshConflictsAfterConflictFileDeletion(false);
        return;
      }
    }

    window.toastManager?.success('toasts.conflictFilesDeleted', 3000, {
      count: selectedItems.length,
    });

    this.selectedConflictFiles.clear();
    this.updateSelectedConflictFilesFooter();
    await this.refreshConflictsAfterConflictFileDeletion(false);
  }

  async refreshConflictsAfterConflictFileDeletion(showDeletedToast = true) {
    if (showDeletedToast) {
      window.toastManager?.success('toasts.conflictFileDeleted', 3000);
    }

    await window.modManager.fetchMods();

    const whitelistPatterns =
      window.settingsManager?.settings.conflictWhitelistPatterns || [];
    const conflictResult =
      await window.modManager.checkConflicts(whitelistPatterns);

    if (conflictResult.success && window.modManager.conflictGroups.length > 0) {
      await this.showConflictModal();
    } else {
      this.closeConflictModal();
      window.toastManager?.success('toasts.noConflictsDetected', 3000);
    }
  }

  async ignoreConflictPath(filePath: string) {
    if (!window.settingsManager || !window.modManager) {
      window.toastManager?.error('toasts.settingsManagerNotAvailable', 4000);
      return;
    }

    const added =
      await window.settingsManager.ignoredConflicts.addIgnoredConflictPath(
        filePath,
        {
          refreshConflicts: false,
        },
      );

    if (!added) {
      return;
    }

    const whitelistPatterns =
      window.settingsManager.settings.conflictWhitelistPatterns || [];
    const conflictResult =
      await window.modManager.checkConflicts(whitelistPatterns);

    if (conflictResult.success && window.modManager.conflictGroups.length > 0) {
      await this.showConflictModal();
    } else {
      this.closeConflictModal();
      window.toastManager?.success('toasts.noConflictsDetected', 3000);
    }
  }

  async showConflictModal() {
    if (
      !window.modManager ||
      !window.modManager.conflictGroups ||
      window.modManager.conflictGroups.length === 0
    ) {
      if (window.toastManager) {
        window.toastManager.error('toasts.noConflictsDetected');
      }
      return;
    }

    const modal = document.querySelector<HTMLElement>('#conflict-modal');
    modal
      ?.querySelector('.conflict-help-btn')
      ?.classList.toggle(
        'conflict-help-btn-unseen',
        !localStorage.getItem('conflictHelpSeen'),
      );
    const summaryEl = document.querySelector<HTMLElement>('#conflict-summary');
    const container = document.querySelector<HTMLElement>(
      '#conflict-list-container',
    );
    const headerBadge = document.querySelector<HTMLElement>(
      '#conflict-header-badge',
    );

    if (!modal || !summaryEl || !container) return;

    if (window.statusBarManager) {
      window.statusBarManager.preserveCurrentStatus();
    }

    const conflictGroups = window.modManager.conflictGroups;

    const t = (key, params = {}) => {
      return window.i18n && window.i18n.t ? window.i18n.t(key, params) : key;
    };

    const totalConflicts = conflictGroups.reduce(
      (sum, group) => sum + group.conflicts.length,
      0,
    );

    if (headerBadge) {
      headerBadge.textContent = t('modals.conflict.badge', {
        count: totalConflicts,
      });
    }

    summaryEl.textContent = t('modals.conflict.summary');

    container.replaceChildren();
    this.selectedConflictFiles.clear();
    this.updateSelectedConflictFilesFooter();

    conflictGroups.forEach((group) => {
      const groupHeader = document.createElement('div');
      groupHeader.className = 'conflict-group-header';

      const groupTitle = document.createElement('h4');
      groupTitle.className = 'conflict-group-title';

      const fighterIcon = document.createElement('i');
      fighterIcon.className = 'bi bi-person-fill';

      const prettyFighterName = window.SSBU_CHARACTERS[group.fighter]?.name;

      const fighterName =
        group.fighter === 'unknown'
          ? t('modals.conflict.unknownFighter') || 'Unknown'
          : prettyFighterName || group.fighter;

      const slotName =
        group.slot === 'unknown'
          ? t('modals.conflict.unknownSlot') || 'Unknown'
          : group.slot;

      groupTitle.appendChild(fighterIcon);
      groupTitle.appendChild(
        document.createTextNode(` ${fighterName} - ${slotName}`),
      );

      groupHeader.appendChild(groupTitle);
      container.appendChild(groupHeader);

      const groupMods = new Map<string, { name: string; path: string }>();
      const fileCounts = new Map<string, number>();
      group.conflicts.forEach((conflict) => {
        conflict.mods.forEach((mod) => {
          groupMods.set(mod.path, mod);
          fileCounts.set(mod.path, (fileCounts.get(mod.path) || 0) + 1);
        });
      });

      const modActions = document.createElement('div');
      modActions.className = 'conflict-group-mods';

      groupMods.forEach((mod) => {
        const modRow = document.createElement('div');
        modRow.className = 'conflict-group-mod';

        const name = document.createElement('span');
        name.className = 'conflict-group-mod-name';
        name.textContent = mod.name;
        name.title = mod.name;

        const fileCount = fileCounts.get(mod.path) || 0;
        const count = document.createElement('span');
        count.className = 'conflict-group-mod-count';
        count.textContent = t('modals.conflict.modFileCount', {
          count: fileCount,
          plural: fileCount > 1 ? 's' : '',
        });

        const slotButton = document.createElement('button');
        slotButton.type = 'button';
        slotButton.className = 'conflict-group-mod-btn';
        const slotIcon = document.createElement('i');
        slotIcon.className = 'bi bi-arrow-repeat';
        const slotLabel = document.createElement('span');
        slotLabel.textContent = t('modals.conflict.changeSlot');
        slotButton.append(slotIcon, slotLabel);
        slotButton.addEventListener('click', () =>
          this.selectModForSlotChange(mod),
        );

        const disableButton = document.createElement('button');
        disableButton.type = 'button';
        disableButton.className = 'conflict-group-mod-btn';
        const disableIcon = document.createElement('i');
        disableIcon.className = 'bi bi-toggle-off';
        const disableLabel = document.createElement('span');
        disableLabel.textContent = t('modals.conflict.disableMod');
        disableButton.append(disableIcon, disableLabel);
        disableButton.addEventListener('click', () =>
          this.selectModForDisable(mod),
        );

        const uninstallButton = document.createElement('button');
        uninstallButton.type = 'button';
        uninstallButton.className =
          'conflict-group-mod-btn conflict-group-mod-btn-danger';
        const uninstallIcon = document.createElement('i');
        uninstallIcon.className = 'bi bi-trash3';
        const uninstallLabel = document.createElement('span');
        uninstallLabel.textContent = t('common.uninstall');
        uninstallButton.append(uninstallIcon, uninstallLabel);
        uninstallButton.addEventListener('click', () =>
          this.selectModForUninstall(mod),
        );

        modRow.append(name, count, slotButton, disableButton, uninstallButton);
        modActions.appendChild(modRow);
      });

      container.appendChild(modActions);

      const filesDetails = document.createElement('details');
      filesDetails.className = 'conflict-files';
      filesDetails.open = true;

      const filesSummary = document.createElement('summary');
      filesSummary.className = 'conflict-files-summary';
      const chevron = document.createElement('i');
      chevron.className = 'bi bi-chevron-right';
      filesSummary.append(
        chevron,
        document.createTextNode(
          ` ${group.conflicts.length} ${t('modals.conflict.conflictsLabel') || 'conflicts'}`,
        ),
      );
      filesDetails.appendChild(filesSummary);

      const table = document.createElement('table');
      table.className = 'conflict-table';

      const thead = document.createElement('thead');
      const headerRow = document.createElement('tr');

      const thFile = document.createElement('th');
      thFile.className = 'conflict-th-file';
      const fileHeaderIcon = document.createElement('i');
      fileHeaderIcon.className = 'bi bi-file-earmark';
      thFile.appendChild(fileHeaderIcon);
      thFile.appendChild(
        document.createTextNode(` ${t('modals.conflict.fileHeader')}`),
      );

      const thMods = document.createElement('th');
      thMods.className = 'conflict-th-mods';
      const modsHeaderIcon = document.createElement('i');
      modsHeaderIcon.className = 'bi bi-people-fill';
      thMods.appendChild(modsHeaderIcon);
      thMods.appendChild(
        document.createTextNode(
          ` ${t('modals.conflict.conflictingModsHeader')}`,
        ),
      );

      headerRow.appendChild(thFile);
      headerRow.appendChild(thMods);
      thead.appendChild(headerRow);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');

      group.conflicts.forEach((conflict) => {
        const row = document.createElement('tr');
        row.className = 'conflict-table-row';

        const tdFile = document.createElement('td');
        tdFile.className = 'conflict-td-file';

        const fileCell = document.createElement('div');
        fileCell.className = 'conflict-file-cell';

        const filePath = document.createElement('span');
        filePath.className = 'conflict-file-path-text';
        filePath.textContent = conflict.filePath;

        const fileActions = document.createElement('div');
        fileActions.className = 'conflict-file-actions';

        const ignoreButton = document.createElement('button');
        ignoreButton.type = 'button';
        ignoreButton.className = 'conflict-ignore-file-btn';
        ignoreButton.setAttribute(
          'aria-label',
          this.t('modals.conflict.ignoreFileAria', {
            filePath: conflict.filePath,
          }),
        );
        const tooltipText = this.t('modals.conflict.ignoreFileTooltip');
        const showTooltip = () =>
          this.showIgnoreTooltip(ignoreButton, tooltipText);
        const hideTooltip = () => this.hideIgnoreTooltip();
        ignoreButton.addEventListener('mouseenter', showTooltip);
        ignoreButton.addEventListener('focus', showTooltip);
        ignoreButton.addEventListener('mouseleave', hideTooltip);
        ignoreButton.addEventListener('blur', hideTooltip);
        ignoreButton.addEventListener('click', (event) => {
          event.stopPropagation();
          hideTooltip();
          this.ignoreConflictPath(conflict.filePath);
        });

        const ignoreIcon = document.createElement('i');
        ignoreIcon.className = 'bi bi-eye-slash';
        const ignoreLabel = document.createElement('span');
        ignoreLabel.textContent = this.t('modals.conflict.ignoreFile');

        ignoreButton.appendChild(ignoreIcon);
        ignoreButton.appendChild(ignoreLabel);
        fileActions.appendChild(ignoreButton);

        fileCell.appendChild(filePath);
        fileCell.appendChild(fileActions);
        tdFile.appendChild(fileCell);

        const tdMods = document.createElement('td');
        tdMods.className = 'conflict-td-mods';
        const modsList = document.createElement('div');
        modsList.className = 'conflict-mods-list';
        conflict.mods.forEach((mod) => {
          const modItem = document.createElement('div');
          modItem.className = 'conflict-mod-item';

          const selectLabel = document.createElement('label');
          selectLabel.className = 'conflict-mod-select-checkbox';

          const selectCheckbox = document.createElement('input');
          selectCheckbox.type = 'checkbox';
          selectCheckbox.setAttribute(
            'aria-label',
            this.t('modals.conflict.selectFileForDeletion', {
              modName: mod.name,
            }),
          );
          selectCheckbox.addEventListener('change', () => {
            this.setConflictFileSelected(
              mod,
              conflict.filePath,
              selectCheckbox.checked,
            );
          });

          selectLabel.appendChild(selectCheckbox);

          const modWarningIcon = document.createElement('i');
          modWarningIcon.className = 'bi bi-exclamation-circle-fill';
          const modName = document.createElement('span');
          modName.textContent = mod.name;
          modItem.appendChild(selectLabel);
          modItem.appendChild(modWarningIcon);
          modItem.appendChild(modName);
          modsList.appendChild(modItem);
        });
        tdMods.appendChild(modsList);

        row.appendChild(tdFile);
        row.appendChild(tdMods);
        tbody.appendChild(row);
      });

      table.appendChild(tbody);

      const listWrapper = document.createElement('div');
      listWrapper.className = 'conflict-list';
      listWrapper.appendChild(table);
      filesDetails.appendChild(listWrapper);
      container.appendChild(filesDetails);
    });

    modal.classList.remove('closing');
    if (window.modalManager) {
      window.modalManager.showOverlay();
    }
    modal.style.display = 'block';

    if (window.i18n && window.i18n.updateDOM) {
      window.i18n.updateDOM();
    }
  }

  showConflictHelp() {
    localStorage.setItem('conflictHelpSeen', '1');
    document
      .querySelector('.conflict-help-btn')
      ?.classList.remove('conflict-help-btn-unseen');

    const body = document.createElement('div');
    for (const key of ['helpWhat', 'helpFix', 'helpFalsePositive']) {
      const paragraph = document.createElement('p');
      paragraph.textContent = this.t(`modals.conflict.${key}`);
      body.appendChild(paragraph);
    }

    window.modalManager.showCustomModal({
      id: 'conflict-help-modal',
      title: this.t('modals.conflict.helpTitle'),
      body,
      size: 'small',
      buttons: [{ text: this.t('common.ok'), type: 'primary' }],
    });
  }

  closeConflictModal(keepOverlay = false) {
    this.hideIgnoreTooltip();
    const modal = document.querySelector<HTMLElement>('#conflict-modal');
    if (modal) {
      modal.classList.add('closing');
      setTimeout(() => {
        modal.style.display = 'none';
        modal.classList.remove('closing');
      }, 300);
    }
    if (window.modalManager && !keepOverlay) {
      window.modalManager.hideOverlay();
    }
    if (window.statusBarManager && !keepOverlay) {
      setTimeout(() => {
        if (!window.statusBarManager.hasModalOpen()) {
          window.statusBarManager.restorePreservedStatus();
        }
      }, 350);
    }
  }

  async selectModForSlotChange(selectedMod: SimpleMod) {
    this.closeConflictModal();

    const fullMod = window.modManager?.mods.find(
      (mod) => mod.path === selectedMod.path,
    );

    if (!window.modManager?.operations || !fullMod) {
      if (window.toastManager) {
        window.toastManager.error('toasts.cannotChangeSlot');
      }
      return;
    }

    await window.modManager.operations.startChangeSlotsFlow(fullMod);
  }

  async selectModForUninstall(selectedMod: SimpleMod) {
    const fullMod = window.modManager?.mods.find(
      (mod) => mod.path === selectedMod.path,
    );

    if (!window.modManager?.operations || !fullMod) {
      window.toastManager?.error('toasts.cannotUninstallMod');
      return;
    }

    this.closeConflictModal();
    await window.modManager.operations.uninstallMod(fullMod);
  }

  _getModsMap() {
    const modsMap: Map<string, SimpleMod> = new Map();

    window.modManager.conflictGroups.forEach((group) => {
      group.conflicts.forEach((conflict) => {
        conflict.mods.forEach((mod) => {
          if (!modsMap.has(mod.path)) {
            const fullMod = window.modManager.mods.find(
              (m) => m.path === mod.path,
            );

            modsMap.set(mod.path, {
              name: mod.name,
              path: mod.path,
              category: fullMod ? fullMod.category : null,
            });
          }
        });
      });
    });

    return modsMap;
  }

  async selectModForDisable(selectedMod: SimpleMod) {
    if (!window.electronAPI?.toggleMod || !window.modManager?.modsPath) {
      window.toastManager?.error('toasts.cannotToggleModStatus');
      return;
    }

    const fullMod = window.modManager.mods.find(
      (mod) => mod.path === selectedMod.path,
    );

    if (fullMod?.status === 'disabled') {
      window.toastManager?.success('toasts.modDisabled');
      return;
    }

    const result = await window.electronAPI.toggleMod(
      selectedMod.path,
      window.modManager.modsPath,
    );

    if (!result.success) {
      window.toastManager?.error(
        result.code === 'MOD_IN_USE'
          ? 'toasts.modInUse'
          : 'toasts.failedToToggleMod',
        4000,
        {
          error: result.error || 'Unknown error',
        },
      );
      return;
    }

    if (result.isNowActive) {
      window.toastManager?.error('toasts.failedToToggleMod', 3000, {
        error: 'Selected mod was already disabled',
      });
      await window.modManager.fetchMods();
      return;
    }

    window.toastManager?.success('toasts.modDisabled');
    await window.modManager.fetchMods();

    const whitelistPatterns =
      window.settingsManager?.settings.conflictWhitelistPatterns || [];
    const conflictResult =
      await window.modManager.checkConflicts(whitelistPatterns);

    if (conflictResult.success && window.modManager.conflictGroups.length > 0) {
      await this.showConflictModal();
    } else {
      this.closeConflictModal();
      window.toastManager?.success('toasts.noConflictsDetected', 3000);
    }
  }

  openAutoSlotChangeModal() {
    if (
      !window.modManager ||
      !window.modManager.conflictGroups ||
      window.modManager.conflictGroups.length === 0
    ) {
      if (window.toastManager) {
        window.toastManager.error('toasts.noConflictsDetected');
      }
      return;
    }

    const modal = document.querySelector<HTMLElement>(
      '#conflict-auto-slot-modal',
    );
    const container = document.querySelector<HTMLElement>(
      '#conflict-auto-slot-mod-list',
    );

    if (!modal || !container) return;

    const extendedRangeToggle = document.querySelector<HTMLInputElement>(
      '#conflict-auto-slot-extended-range',
    );
    if (extendedRangeToggle) {
      extendedRangeToggle.checked = false;
    }

    const modsMap = this._getModsMap();

    this.autoSlotChangeMods = Array.from(modsMap.values());

    if (this.autoSlotChangeMods.length === 0) {
      if (window.toastManager) {
        window.toastManager.error('toasts.noModsFoundInConflicts');
      }

      return;
    }

    container.replaceChildren();

    const t = (key, params = {}) => {
      return window.i18n && window.i18n.t ? window.i18n.t(key, params) : key;
    };

    this.autoSlotChangeMods.forEach((mod, index) => {
      const modItem = document.createElement('div');
      modItem.className = 'conflict-auto-slot-mod-item';

      const isStage = mod.category && mod.category.toLowerCase() === 'stages';
      if (isStage) {
        modItem.classList.add('conflict-auto-slot-mod-item-stage');
      }

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.id = `auto-slot-mod-${index}`;
      checkbox.className = 'conflict-auto-slot-checkbox';
      checkbox.checked = !!isStage;
      checkbox.dataset.modPath = mod.path;

      const label = document.createElement('label');
      label.htmlFor = `auto-slot-mod-${index}`;
      label.className = 'conflict-auto-slot-label';

      const icon = document.createElement('i');
      icon.className = isStage ? 'bi bi-image-fill' : 'bi bi-folder-fill';

      const name = document.createElement('span');
      name.className = 'conflict-auto-slot-mod-name';
      name.textContent = mod.name;

      if (isStage) {
        const stageBadge = document.createElement('span');
        stageBadge.className = 'conflict-auto-slot-stage-badge';
        stageBadge.textContent = t('modals.autoSlotChange.stageMod');
        label.appendChild(icon);
        label.appendChild(name);
        label.appendChild(stageBadge);
      } else {
        label.appendChild(icon);
        label.appendChild(name);
      }

      modItem.appendChild(checkbox);
      modItem.appendChild(label);
      container.appendChild(modItem);
    });

    this.closeConflictModal(true);

    if (window.modalManager) {
      window.modalManager.showOverlay();
    }

    setTimeout(() => {
      modal.classList.remove('closing');
      modal.style.display = 'block';

      if (window.i18n && window.i18n.updateDOM) {
        window.i18n.updateDOM();
      }
    }, 100);
  }

  closeAutoSlotChangeModal() {
    const modal = document.querySelector<HTMLElement>(
      '#conflict-auto-slot-modal',
    );

    if (modal) {
      modal.classList.add('closing');
      setTimeout(() => {
        modal.style.display = 'none';
        modal.classList.remove('closing');
      }, 300);
    }

    if (window.modalManager) {
      window.modalManager.hideOverlay();
    }

    this.autoSlotChangeMods = [];
  }

  async applyAutoSlotChanges() {
    if (!window.modManager || !window.modManager.modsPath) {
      if (window.toastManager) {
        window.toastManager.error('toasts.cannotChangeSlot');
      }
      return;
    }

    const excludedModPaths = new Set();
    const checkboxes = document.querySelectorAll<HTMLInputElement>(
      '.conflict-auto-slot-checkbox:checked',
    );

    checkboxes.forEach((checkbox) => {
      excludedModPaths.add(checkbox.dataset.modPath);
    });

    const modsToChange = this.autoSlotChangeMods.filter(
      (mod) => !excludedModPaths.has(mod.path),
    );

    if (modsToChange.length === 0) {
      if (window.toastManager) {
        window.toastManager.error('toasts.noModsToChange');
      }

      return;
    }

    this.closeAutoSlotChangeModal();

    if (window.toastManager) {
      window.toastManager.info('toasts.processingSlotChanges');
    }

    let successCount = 0;
    let errorCount = 0;
    const changedModPaths = new Set<string>();

    const errors: string[] = [];
    const changingModPaths = new Set(modsToChange.map((mod) => mod.path));
    const allowExtendedSlots = !!document.querySelector<HTMLInputElement>(
      '#conflict-auto-slot-extended-range',
    )?.checked;
    const maxCandidateSlot = allowExtendedSlots ? 32 : 15;
    const candidateSlots = Array.from(
      { length: maxCandidateSlot + 1 },
      (_, index) => `c${index.toString().padStart(2, '0')}`,
    );
    const occupiedSlotsByFighter = new Map<string, Set<string>>();

    const reserveSlot = (fighterId: string, slotName: string) => {
      if (!occupiedSlotsByFighter.has(fighterId)) {
        occupiedSlotsByFighter.set(fighterId, new Set());
      }

      occupiedSlotsByFighter.get(fighterId)!.add(slotName);
    };

    const getFreeSlot = (
      fighterId: string,
      currentSlots: Set<string>,
      reservedSlots: Set<string>,
    ): string | null => {
      const occupiedSlots =
        occupiedSlotsByFighter.get(fighterId) || new Set<string>();

      const preferredSlot = candidateSlots.find(
        (slotName) =>
          !currentSlots.has(slotName) &&
          !occupiedSlots.has(slotName) &&
          !reservedSlots.has(slotName),
      );

      if (preferredSlot) {
        return preferredSlot;
      }

      return (
        candidateSlots.find(
          (slotName) =>
            !occupiedSlots.has(slotName) && !reservedSlots.has(slotName),
        ) || null
      );
    };

    if (window.electronAPI?.scanMod && window.modManager.mods) {
      const occupiedMods = window.modManager.mods.filter(
        (mod) =>
          mod.status !== 'disabled' &&
          !!mod.path &&
          !changingModPaths.has(mod.path),
      );

      for (const occupiedMod of occupiedMods) {
        try {
          const scanModResult = await window.electronAPI.scanMod(
            occupiedMod.path,
          );

          if (!scanModResult.success || !scanModResult.data?.pathData) {
            continue;
          }

          Object.entries(scanModResult.data.pathData).forEach(
            ([fighterId, fighterData]) => {
              Object.keys(fighterData as Record<string, unknown>).forEach(
                (slotName) => {
                  reserveSlot(fighterId, slotName);
                },
              );
            },
          );
        } catch (error) {
          console.warn(
            `Unable to scan occupied slots for ${occupiedMod.name}:`,
            error,
          );
        }
      }
    }

    for (const mod of modsToChange) {
      try {
        if (!window.electronAPI || !window.electronAPI.scanMod) {
          errors.push(`${mod.name}: API not available`);
          errorCount++;
          continue;
        }

        const scanModResult = await window.electronAPI.scanMod(mod.path);

        if (
          !scanModResult.success ||
          !(Object.keys(scanModResult.data.pathData).length > 0)
        ) {
          continue;
        }

        if (scanModResult.data.currentSlots.length === 0) {
          continue;
        }

        const slotAssignmentsByFighter = new Map<string, Map<string, string>>();
        const reservedSlotsByFighter = new Map<string, Set<string>>();
        let hasMissingSlot = false;

        for (const fighterId of Object.keys(scanModResult.data.pathData)) {
          const fighterSlots = Object.keys(
            scanModResult.data.pathData[fighterId],
          ).sort();
          const currentSlots = new Set(fighterSlots);

          const slotAssignments = new Map<string, string>();
          const reservedSlots = new Set<string>();
          reservedSlotsByFighter.set(fighterId, reservedSlots);

          for (const originalSlot of fighterSlots) {
            const availableSlotName = getFreeSlot(
              fighterId,
              currentSlots,
              reservedSlots,
            );

            if (!availableSlotName) {
              errors.push(
                `${mod.name}: No available slot for ${fighterId}/${originalSlot}`,
              );
              errorCount++;
              hasMissingSlot = true;
              break;
            }

            slotAssignments.set(originalSlot, availableSlotName);
            reservedSlots.add(availableSlotName);
          }

          if (hasMissingSlot) break;

          slotAssignmentsByFighter.set(fighterId, slotAssignments);
        }

        if (hasMissingSlot) {
          continue;
        }

        if (slotAssignmentsByFighter.size > 0) {
          if (window.electronAPI && window.electronAPI.changeSlots) {
            const applyResult = await window.electronAPI.changeSlots(
              mod.path,
              scanModResult.data.pathData,
              slotAssignmentsByFighter,
              new Map(),
            );

            if (applyResult.success) {
              reservedSlotsByFighter.forEach((slots, fighterId) => {
                slots.forEach((slotName) => reserveSlot(fighterId, slotName));
              });
              successCount++;
              changedModPaths.add(mod.path);
            } else {
              errors.push(
                `${mod.name}: ${applyResult.error || 'Failed to apply changes'}`,
              );
              errorCount++;
            }
          } else {
            errors.push(`${mod.name}: Cannot apply slot changes`);
            errorCount++;
          }
        }
      } catch (error) {
        console.error(`Error processing mod ${mod.name}:`, error);
        errors.push(`${mod.name}: ${error.message}`);
        errorCount++;
      }
    }

    if (successCount > 0) {
      await window.modManager.fetchMods([...changedModPaths]);

      if (
        window.settingsManager &&
        window.settingsManager.settings.conflictDetectionEnabled
      ) {
        const whitelistPatterns =
          window.settingsManager.settings.conflictWhitelistPatterns || [];

        setTimeout(() => {
          window.modManager.checkConflicts(whitelistPatterns);
        }, 500);
      }
    }

    if (window.toastManager) {
      if (errorCount === 0) {
        window.toastManager.success('toasts.slotChangesSuccess', 3000, {
          count: successCount,
        });
      } else if (successCount > 0) {
        window.toastManager.warning('toasts.slotChangesPartialSuccess', 5000, {
          success: successCount,
          error: errorCount,
        });
      } else {
        const t = (key, params = {}) => {
          return window.i18n && window.i18n.t
            ? window.i18n.t(key, params)
            : key;
        };

        window.toastManager.error(
          'toasts.slotChangesFailed',
          5000,
          { count: errorCount },
          {
            actionButton:
              errorCount > 0
                ? {
                    text: t('toasts.viewLogs'),

                    onClick: () => {
                      const settingsBtn = document.querySelector<HTMLElement>(
                        '[data-tab="settings"]',
                      );

                      if (settingsBtn) {
                        settingsBtn.click();
                      }

                      setTimeout(() => {
                        if (window.settingsManager) {
                          window.settingsManager.switchSettingsTab('logs');

                          if (window.logsManager) {
                            setTimeout(() => {
                              window.logsManager.reinitialize();
                            }, 250);
                          }
                        }
                      }, 500);
                    },
                  }
                : undefined,
          },
        );
      }
    }

    if (errors.length > 0) {
      console.error('Auto slot change errors:', errors);
    }
  }
}

if (typeof window !== 'undefined') {
  window.conflictModalManager = new ConflictModalManager();
}
