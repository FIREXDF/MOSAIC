import { PathData } from '../../../main/mod-utils/mod-scanner';
import type {
  ArchiveChoice,
  ArchiveChoiceRequest,
} from '../../../main/mod-utils/mod-warnings';

type SlotAssignments = Map<string, string>;

type SlotAssignmentsByFighter = Map<string, SlotAssignments>;

type SlotUsageMod = { name: string; path: string; files: string[] };
type SlotUsageByFighter = Map<string, Map<string, { mods: SlotUsageMod[] }>>;

export interface CustomModalButton {
  text: string;
  type?: string;
  id?: string;
  onClick?: (
    e: MouseEvent,
    modal: HTMLElement,
  ) => void | boolean | Promise<void | boolean>;
  closeOnClick?: boolean;
}

export interface CustomModalOptions {
  id?: string;
  title: string;
  body: string | HTMLElement;
  size?: 'normal' | 'large' | 'small' | 'fullscreen' | string;
  buttons?: CustomModalButton[];
  onClose?: () => void;
  escapeToClose?: boolean;
  clickOverlayToClose?: boolean;
}

interface TextFileNoticeEntry {
  modName: string;
  modPath: string;
  relativePath: string;
}

class ModalManager {
  currentMod: any | null;
  renameCallback: ((newName: string) => void) | null;
  uninstallCallback: (() => void) | null;
  deletePluginCallback: (() => void) | null;
  currentPlugin: any | null;
  editInfoCallback: ((info: any) => void) | null;
  advancedInfoCallback: (() => void) | null;
  currentModPath: string | null;
  fighterPathData: PathData[string];
  fighterNames: string[];
  rawFighterNames: string[];
  selectedFighterName: string | null;
  pathData: PathData;
  slotUsageByFighter: SlotUsageByFighter | null;
  showExtendedSlots = false;
  installQueue: {
    url: string;
    downloadId: string;
    modId: string;
    modType: string;
  }[];

  slotAssignments: SlotAssignmentsByFighter;
  deletedSlots: Map<string, Set<string>> = new Map();

  changeSlotCallback?:
    | ((
        slotAssignments: SlotAssignmentsByFighter,
        deletedSlots: Map<string, Set<string>>,
      ) => void)
    | null;

  constructor() {
    this.currentMod = null;
    this.renameCallback = null;
    this.uninstallCallback = null;
    this.deletePluginCallback = null;
    this.currentPlugin = null;
    this.editInfoCallback = null;
    this.advancedInfoCallback = null;
    this.currentModPath = null;
    this.installQueue = [];
    this.slotAssignments = new Map();
    this.fighterNames = [];
    this.rawFighterNames = [];
    this.selectedFighterName = null;
    this.slotUsageByFighter = null;
  }

  _getAnimationDelay() {
    const noAnimations = document.body.classList.contains('no-animations');
    return noAnimations ? 0 : 300;
  }

  showOverlay() {
    const overlay = document.querySelector<HTMLElement>('#modal-overlay');

    if (overlay) {
      overlay.classList.remove('closing');
      overlay.style.display = 'block';
      overlay.style.opacity = '1';
      overlay.style.zIndex = '9999';
    }
  }

  hideOverlay() {
    const visibleModals = Array.from(
      document.querySelectorAll<HTMLElement>('.modal'),
    ).filter(
      (m) => m.style.display === 'block' && !m.classList.contains('closing'),
    );

    if (visibleModals.length > 0) {
      return;
    }

    const overlay = document.querySelector<HTMLElement>('#modal-overlay');

    if (overlay) {
      this.closeModal(overlay, {
        skipHideOverlay: true,

        onModalClosed: () => {
          const stillVisibleModals = Array.from(
            document.querySelectorAll<HTMLElement>('.modal'),
          ).filter(
            (m) =>
              m.style.display === 'block' && !m.classList.contains('closing'),
          );

          if (stillVisibleModals.length === 0) {
            overlay.style.display = 'none';
            overlay.classList.remove('closing');
          } else {
            overlay.classList.remove('closing');
            overlay.style.display = 'block';
            overlay.style.opacity = '1';
          }
        },
      });
    }
  }

  closeModal(
    modalIdOrElement: string | HTMLElement,
    options: { onModalClosed?: () => void; skipHideOverlay?: boolean } = {},
  ) {
    const modal =
      typeof modalIdOrElement === 'string'
        ? document.querySelector<HTMLElement>(`#${modalIdOrElement}`)
        : modalIdOrElement;

    if (modal) {
      modal.classList.add('closing');

      setTimeout(() => {
        modal.style.display = 'none';
        modal.classList.remove('closing');

        options.onModalClosed?.();
      }, this._getAnimationDelay());
    }

    if (!options.skipHideOverlay) {
      this.hideOverlay();
    }
  }

  openRenameModal(_mod, _callback) {}
  closeRenameModal() {}
  confirmRename() {}

  openUninstallModal(_mod, _callback) {}
  closeUninstallModal() {}
  confirmUninstall() {}

  showAlert(_type, _title?, _message?, _params?) {}
  closeAlertModal() {}

  showTextFileNotice(textFiles: TextFileNoticeEntry[]) {
    if (!textFiles.length) return;

    const t = (key: string, params: Record<string, string> = {}) =>
      window.i18n?.t?.(key, params) || key;
    const body = document.createElement('div');
    const message = document.createElement('p');
    message.textContent = t('modals.textFileNotice.message', {
      count: String(textFiles.length),
    });
    body.appendChild(message);

    const fileList = document.createElement('ul');
    fileList.className = 'text-file-notice-list';
    textFiles.forEach((textFile) => {
      const item = document.createElement('li');
      const openButton = document.createElement('button');
      openButton.type = 'button';
      openButton.className = 'text-file-notice-file';
      openButton.textContent = `${textFile.modName}/${textFile.relativePath}`;
      openButton.title = t('modals.textFileNotice.openFile');
      openButton.addEventListener('click', async () => {
        openButton.disabled = true;
        const originalText = openButton.textContent;
        openButton.textContent = t('modals.textFileNotice.loading');

        try {
          const result = await window.electronAPI.readModFilePreview(
            textFile.modPath,
            textFile.relativePath,
          );
          const readerBody = document.createElement('div');

          if (!result.success || !result.previewable) {
            const error = document.createElement('p');
            error.textContent = t('modals.textFileNotice.readError');
            readerBody.appendChild(error);
          } else {
            const content = document.createElement('pre');
            content.className = 'text-file-notice-content';
            content.textContent = result.content || '';
            readerBody.appendChild(content);

            if (result.truncated) {
              const truncated = document.createElement('p');
              truncated.className = 'modal-hint';
              truncated.textContent = t('modals.textFileNotice.truncated');
              readerBody.appendChild(truncated);
            }
          }

          this.showCustomModal({
            title: `${textFile.modName} — ${textFile.relativePath}`,
            body: readerBody,
            size: 'large',
            buttons: [
              {
                text: t('modals.textFileNotice.back'),
                type: 'primary',
              },
            ],
          });
        } catch (error) {
          const readerBody = document.createElement('p');
          readerBody.textContent = t('modals.textFileNotice.readError');
          this.showCustomModal({
            title: textFile.relativePath,
            body: readerBody,
          });
        } finally {
          openButton.disabled = false;
          openButton.textContent = originalText;
        }
      });
      item.appendChild(openButton);
      fileList.appendChild(item);
    });
    body.appendChild(fileList);

    this.showCustomModal({
      title: t('modals.textFileNotice.title'),
      body,
      size: 'large',
      buttons: [
        {
          text: t('common.close'),
          type: 'primary',
        },
      ],
    });
  }

  confirmModWarning(
    kind:
      | 'replace'
      | 'duplicateDisabled'
      | 'permanentDelete'
      | 'permanentDeleteFile'
      | 'deleteBackups'
      | 'deletePluginBackups'
      | 'restorePlugin'
      | 'reinstallArcropolis',
    name = '',
  ): Promise<boolean> {
    const t = (key: string) => window.i18n?.t?.(key, { name }) || key;
    const copy = (part: string) => t(`modals.modWarning.${kind}${part}`);

    const body = document.createElement('div');
    const message = document.createElement('p');
    message.className = 'modal-warning';
    message.textContent = copy('Message');
    const hint = document.createElement('p');
    hint.className = 'modal-hint';
    hint.textContent = copy('Hint');
    body.append(message, hint);

    return new Promise((resolve) => {
      let accepted = false;

      this.showCustomModal({
        title: copy('Title'),
        body,
        clickOverlayToClose: false,
        buttons:
          kind === 'duplicateDisabled'
            ? [{ text: t('common.ok'), type: 'primary' }]
            : [
                { text: t('common.cancel'), type: 'cancel' },
                {
                  text: copy('Confirm'),
                  type: 'danger',
                  onClick: () => {
                    accepted = true;
                  },
                },
              ],
        onClose: () => resolve(accepted),
      });
    });
  }

  chooseArchiveContents(request: ArchiveChoiceRequest): Promise<ArchiveChoice> {
    const t = (key: string, params = {}) =>
      window.i18n?.t?.(`modals.archiveChoice.${key}`, params) || key;

    const body = document.createElement('div');
    body.className = 'archive-choice';
    const intro = document.createElement('p');
    intro.className = 'modal-hint';
    intro.textContent = request.archiveName
      ? t('intro', { name: request.archiveName })
      : t('introUnnamed');
    body.appendChild(intro);

    const list = document.createElement('div');
    list.className = 'archive-choice-list';
    const rows: {
      id: string;
      checkbox: HTMLInputElement;
      radios: HTMLInputElement[];
    }[] = [];
    let lastGroup = '';

    for (const item of request.items) {
      const group = item.group.join(' / ');
      if (group && group !== lastGroup) {
        const heading = document.createElement('div');
        heading.className = 'archive-choice-group';
        heading.textContent = group;
        list.appendChild(heading);
      }
      lastGroup = group;

      const row = document.createElement('label');
      row.className = 'archive-choice-item';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = item.kind !== 'unknown';
      const name = document.createElement('span');
      name.className = 'archive-choice-name';
      name.textContent = item.name;
      row.appendChild(checkbox);
      if (item.preview) {
        const preview = document.createElement('img');
        preview.className = 'archive-choice-preview';
        preview.src = item.preview;
        preview.alt = '';
        row.appendChild(preview);
      }
      row.appendChild(name);

      const note =
        item.kind === 'unknown'
          ? t('kindUnknown')
          : item.kind === 'sd'
            ? t('kindSd')
            : item.kind === 'ultimate'
              ? t('kindUltimate')
              : '';
      if (note) {
        const noteEl = document.createElement('span');
        noteEl.className = 'archive-choice-note';
        noteEl.textContent = note;
        row.appendChild(noteEl);
      }
      list.appendChild(row);

      const info = item.info;
      if (info) {
        const infoBtn = document.createElement('button');
        infoBtn.type = 'button';
        infoBtn.className = 'archive-choice-info-btn';
        infoBtn.textContent = t('showInfo');
        infoBtn.setAttribute('aria-expanded', 'false');
        const infoText = document.createElement('div');
        infoText.className = 'archive-choice-info';
        infoText.hidden = true;
        for (const [key, label] of [
          ['display_name', 'name'],
          ['authors', 'authors'],
          ['version', 'version'],
          ['category', 'category'],
          ['description', 'description'],
          ['url', 'url'],
        ] as const) {
          const value = info[key]?.trim();
          if (!value) continue;
          const field = document.createElement('div');
          field.className = 'mod-info-item';
          const fieldLabel = document.createElement('div');
          fieldLabel.className = 'mod-info-label';
          fieldLabel.textContent =
            window.i18n?.t?.(`tools.modInfo.${label}`) || label;
          const fieldValue = document.createElement(
            key === 'url' ? 'a' : 'div',
          );
          fieldValue.className =
            key === 'url'
              ? 'mod-info-value mod-info-link'
              : key === 'description'
                ? 'mod-info-value mod-info-description'
                : 'mod-info-value';
          fieldValue.textContent = value;
          if (key === 'url') {
            (fieldValue as HTMLAnchorElement).href = '#';
            fieldValue.addEventListener('click', (event) => {
              event.preventDefault();
              window.electronAPI.openUrl(value);
            });
          }
          field.append(fieldLabel, fieldValue);
          infoText.appendChild(field);
        }
        infoBtn.addEventListener('click', (event) => {
          event.preventDefault();
          infoText.hidden = !infoText.hidden;
          infoBtn.textContent = t(infoText.hidden ? 'showInfo' : 'hideInfo');
          infoBtn.setAttribute('aria-expanded', String(!infoText.hidden));
        });
        row.appendChild(infoBtn);
        list.appendChild(infoText);
      }

      const radios: HTMLInputElement[] = [];
      if (item.options.length) {
        const optionsEl = document.createElement('div');
        optionsEl.className = 'archive-choice-options';
        [t('baseOption'), ...item.options].forEach((label, index) => {
          const optionRow = document.createElement('label');
          const radio = document.createElement('input');
          radio.type = 'radio';
          radio.name = `archive-choice-${request.requestId}-${item.id}`;
          radio.value = String(index - 1);
          radio.checked = index === 0;
          const text = document.createElement('span');
          text.textContent = label;
          optionRow.append(radio, text);
          optionsEl.appendChild(optionRow);
          radios.push(radio);
        });
        checkbox.addEventListener('change', () => {
          radios.forEach((radio) => (radio.disabled = !checkbox.checked));
        });
        list.appendChild(optionsEl);
      }

      rows.push({ id: item.id, checkbox, radios });
    }
    body.appendChild(list);

    for (const [key, entries] of [
      ['ignoredTitle', request.ignoredFiles],
      ['unplacedTitle', request.unplaced],
    ] as const) {
      if (!entries.length) continue;
      const title = document.createElement('p');
      title.className = 'modal-warning';
      title.textContent = t(key);
      const files = document.createElement('ul');
      files.className = 'archive-choice-files';
      for (const entry of entries) {
        const li = document.createElement('li');
        li.textContent = entry;
        files.appendChild(li);
      }
      body.append(title, files);
    }

    return new Promise((resolve) => {
      let choice: ArchiveChoice = null;

      this.showCustomModal({
        title: t('title'),
        body,
        size: 'large',
        clickOverlayToClose: false,
        buttons: [
          {
            text: window.i18n?.t?.('common.cancel') || 'Cancel',
            type: 'cancel',
          },
          {
            text: t('install'),
            type: 'primary',
            onClick: () => {
              choice = rows
                .filter((row) => row.checkbox.checked)
                .map((row) => ({
                  id: row.id,
                  option: Number(
                    row.radios.find((radio) => radio.checked)?.value ?? -1,
                  ),
                }));
            },
          },
        ],
        onClose: () => resolve(choice),
      });
    });
  }

  openDeletePluginModal(_plugin, _callback) {}
  closeDeletePluginModal() {}
  confirmDeletePlugin() {}

  openChangeSlotModal(_mod, _modData, _callback) {}
  closeChangeSlotModal() {}
  confirmChangeSlots() {}
  isApplyingSlotChanges = false;

  openEditInfoModal(_modPath, _currentInfo, _callback) {}
  closeEditInfoModal() {}
  confirmEditInfo() {}

  openAdvancedInfoModal(_modPath, _currentTomlContent) {}
  closeAdvancedInfoModal() {}
  refreshEditInfoPreview?() {}
  openEditInfoPreviewPicker?() {}
  handleEditInfoPreviewSelected?(_input) {}
  preparePreviewWebpData?(_file) {}
  async confirmAdvancedInfo() {}

  async openInstallConfirmModal(_url, _downloadId, _modId, _modType = 'Mod') {}
  closeInstallConfirmModal() {}
  confirmInstall() {}
  cancelInstallConfirm() {}
  cancelAllInstalls() {}

  openPluginUpdateModal(_updates, _plugins) {}
  closePluginUpdateModal() {}
  openModUpdateModal(_updates) {}

  async openPluginMarketplaceModal() {}
  closePluginMarketplaceModal() {}
  renderMarketplaceResults(_plugins, _container, _installedRepos = []) {}

  openPluginUpdateIntroModal(_onEnable, _onDisable) {}

  showCustomModal(options: CustomModalOptions): HTMLElement {
    const modalId = options.id || `custom-modal-${Date.now()}`;

    const existingModal = document.getElementById(modalId);
    if (existingModal) {
      existingModal.remove();
    }

    const hasVisibleModalBehind = Array.from(
      document.querySelectorAll<HTMLElement>('.modal'),
    ).some(
      (candidate) =>
        (candidate.style.display === 'block' ||
          candidate.style.display === 'flex') &&
        !candidate.classList.contains('closing'),
    );

    const modal = document.createElement('div');
    const sizeClass =
      options.size && options.size !== 'normal' ? `modal-${options.size}` : '';
    modal.className = `modal ${sizeClass}`.trim();
    modal.classList.toggle('modal-stacked', hasVisibleModalBehind);
    modal.id = modalId;
    if (options.clickOverlayToClose === false) {
      modal.dataset.blocking = 'true';
    }

    const header = document.createElement('div');
    header.className = 'modal-header';
    const title = document.createElement('h3');
    title.textContent = options.title;
    header.appendChild(title);

    const body = document.createElement('div');
    body.className = 'modal-body';
    if (typeof options.body === 'string') {
      body.innerHTML = options.body;
    } else if (options.body instanceof HTMLElement) {
      body.appendChild(options.body);
    }

    modal.appendChild(header);
    modal.appendChild(body);

    if (options.buttons && options.buttons.length > 0) {
      const footer = document.createElement('div');
      footer.className = 'modal-footer';

      options.buttons.forEach((btnConfig, index) => {
        const btn = document.createElement('button');
        const btnType = btnConfig.type || 'secondary';
        btn.className = `modal-btn modal-btn-${btnType}`;
        btn.textContent = btnConfig.text;
        if (btnConfig.id) btn.id = btnConfig.id;

        btn.addEventListener('click', async (e) => {
          let shouldClose = btnConfig.closeOnClick !== false;

          if (btnConfig.onClick) {
            try {
              const result = await btnConfig.onClick(e, modal);
              if (result === false) {
                shouldClose = false;
              }
            } catch (err) {
              shouldClose = false;
            }
          }

          if (shouldClose) {
            this.closeModal(modal, {
              onModalClosed: () => {
                modal.remove();
                if (options.onClose) options.onClose();
              },
            });
            if (escapeHandler) {
              document.removeEventListener('keydown', escapeHandler);
            }
          }
        });

        footer.appendChild(btn);
      });
      modal.appendChild(footer);
    } else {
      const footer = document.createElement('div');
      footer.className = 'modal-footer';
      const closeBtn = document.createElement('button');
      closeBtn.className = 'modal-btn modal-btn-secondary';
      closeBtn.textContent = 'Close';
      closeBtn.addEventListener('click', () => {
        this.closeModal(modal, {
          onModalClosed: () => {
            modal.remove();
            if (options.onClose) options.onClose();
          },
        });
        if (escapeHandler) {
          document.removeEventListener('keydown', escapeHandler);
        }
      });
      footer.appendChild(closeBtn);
      modal.appendChild(footer);
    }

    let overlay = document.querySelector<HTMLElement>('#modal-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'modal-overlay';
      document.body.appendChild(overlay);
    }

    document.body.appendChild(modal);
    this.showOverlay();
    modal.style.display = 'block';

    if (window.i18n && window.i18n.updateDOM) {
      window.i18n.updateDOM();
    }

    let escapeHandler: ((e: KeyboardEvent) => void) | null = null;
    if (options.escapeToClose !== false) {
      escapeHandler = (e: KeyboardEvent) => {
        const visibleModals = Array.from(
          document.querySelectorAll<HTMLElement>('.modal'),
        ).filter(
          (m) =>
            m.style.display === 'block' && !m.classList.contains('closing'),
        );
        const isTopmost = visibleModals[visibleModals.length - 1] === modal;

        if (e.key === 'Escape' && isTopmost) {
          this.closeModal(modal, {
            onModalClosed: () => {
              modal.remove();
              if (options.onClose) options.onClose();
            },
          });
          document.removeEventListener('keydown', escapeHandler!);
        }
      };
      document.addEventListener('keydown', escapeHandler);
    }

    return modal;
  }
}

if (typeof window !== 'undefined') {
  window.ModalManagerClass = ModalManager;
  const modalManager = (window.modalManager = new ModalManager());

  window.electronAPI?.onModWarningRequest?.(async (request) => {
    const accepted = await modalManager.confirmModWarning(
      request.kind,
      request.modName,
    );
    window.electronAPI.respondModWarning(request.requestId, accepted);
  });

  window.electronAPI?.onModArchiveChoiceRequest?.(async (request) => {
    const choice = await modalManager.chooseArchiveContents(request);
    window.electronAPI.respondModArchiveChoice(request.requestId, choice);
  });

  document.addEventListener('DOMContentLoaded', () => {
    const overlay = document.querySelector<HTMLElement>('#modal-overlay');

    if (overlay) {
      let pointerStartedOnOverlay = false;
      overlay.addEventListener('pointerdown', (e) => {
        pointerStartedOnOverlay = e.target === overlay;
      });
      overlay.addEventListener('click', (e) => {
        const shouldClose = pointerStartedOnOverlay && e.target === overlay;
        pointerStartedOnOverlay = false;
        if (!shouldClose) {
          return;
        }

        const blockingModal = document.querySelector<HTMLElement>(
          '.modal[data-blocking="true"]',
        );

        if (
          blockingModal &&
          blockingModal.style.display !== 'none' &&
          !blockingModal.classList.contains('closing')
        ) {
          return;
        }

        modalManager.closeRenameModal();
        modalManager.closeUninstallModal();
        modalManager.closeAlertModal();
        modalManager.closeChangeSlotModal();
        modalManager.closeEditInfoModal();
        modalManager.closeAdvancedInfoModal();
        modalManager.closeInstallConfirmModal();
        modalManager.closePluginUpdateModal();
        modalManager.closePluginMarketplaceModal();

        if (window.smartRenameManager) {
          window.smartRenameManager.closeSelectModal();
          window.smartRenameManager.closePreviewModal();
        }

        if (window.conflictModalManager) {
          window.conflictModalManager.closeConflictModal();
          window.conflictModalManager.closeSlotChangeModal();
          window.conflictModalManager.closeAutoSlotChangeModal();
        }
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const blockingModal = document.querySelector<HTMLElement>(
          '.modal[data-blocking="true"]',
        );
        if (
          blockingModal &&
          blockingModal.style.display !== 'none' &&
          !blockingModal.classList.contains('closing')
        ) {
          return;
        }

        modalManager.closeRenameModal();
        modalManager.closeUninstallModal();
        modalManager.closeAlertModal();
        modalManager.closeDeletePluginModal();
        modalManager.closeChangeSlotModal();
        modalManager.closeEditInfoModal();
        modalManager.closeAdvancedInfoModal();
        modalManager.closeInstallConfirmModal();

        if (window.smartRenameManager) {
          window.smartRenameManager.closeSelectModal();
          window.smartRenameManager.closePreviewModal();
        }

        if (window.conflictModalManager) {
          window.conflictModalManager.closeConflictModal();
          window.conflictModalManager.closeSlotChangeModal();
          window.conflictModalManager.closeAutoSlotChangeModal();
        }
      }
    });
  });
}

export { type ModalManager };
