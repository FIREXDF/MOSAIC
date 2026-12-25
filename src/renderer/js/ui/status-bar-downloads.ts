class StatusBarDownloads {
  manager: Window['statusBarManager'];

  constructor(manager: Window['statusBarManager']) {
    this.manager = manager;
  }

  completeSwitchTransfer(
    transferredCount = 0,
    transferMethod: 'ftp' | 'drive' | 'mtp' = 'ftp',
  ) {
    this.manager.hasActiveDownloads = false;
    this.renderCollapsedDownload(null);

    const completedStatus =
      transferredCount > 0
        ? this.manager.t(`statusBar.${transferMethod}CompletedWithFiles`, {
            count: transferredCount,
          })
        : this.manager.t(`statusBar.${transferMethod}Completed`);

    this.manager.showTemporaryStatus(completedStatus, { autoRestoreMs: 2600 });

    if (this.manager.isEnhancedStatusBarEnabled()) {
      this.manager.userDismissedExtendedBar = false;
      this.manager.lastExtendedBarData = `switch-complete:${Date.now()}`;
      this.updateExtendedBar({
        type: 'success',
        fileName: completedStatus,
      });

      setTimeout(() => {
        const bottomBar = document.getElementById('main-status-bar');
        if (bottomBar?.classList.contains('success-mode')) {
          this.updateExtendedBar({ type: 'none' });
        }
        this.manager.refreshStandardStatus();
      }, 2200);
      return;
    }

    this.updateExtendedBar({ type: 'none' });
    this.manager.refreshStandardStatus();
  }

  _getDownloadDisplayName(dl: DownloadItem): string {
    if (dl.modName) return dl.modName;
    if (dl.statusText && !/downloading|^extracting mod/i.test(dl.statusText))
      return dl.statusText;
    const name = dl.fileName || '';
    if (/^\d+$/.test(name) || name === 'mod.zip')
      return this.manager.t('statusBar.downloading');
    return name;
  }

  getDownloadPhase(dl: DownloadItem) {
    if (dl.phaseLabel) {
      return {
        label: dl.phaseLabel,
        icon: dl.iconClass || 'bi-cloud-arrow-down-fill',
        busy: false,
      };
    }

    const status = (dl.statusText || '').toLowerCase();
    if (status.includes('extract')) {
      return {
        label: this.manager.t('statusBar.extracting'),
        icon: 'bi-file-zip-fill',
        busy: true,
      };
    }
    if (status.includes('verif')) {
      return {
        label: this.manager.t('statusBar.verifying'),
        icon: 'bi-shield-check',
        busy: true,
      };
    }

    return {
      label: this.manager.t('statusBar.downloading'),
      icon: dl.iconClass || 'bi-cloud-arrow-down-fill',
      busy: false,
    };
  }

  renderCollapsedDownload(download: CollapsedDownload | null) {
    const button = document.querySelector<HTMLElement>('#status-bar-download');
    const line = document.querySelector<HTMLElement>('#status-bar-progress');
    if (!button || !line || this.manager.pendingDynamicIsland) return;

    button.hidden = !download;
    line.hidden = !download;
    if (!download) return;

    button.title = download.name;
    button.toggleAttribute(
      'disabled',
      !this.manager.isEnhancedStatusBarEnabled(),
    );
    button.querySelector('.bottom-download-name')!.textContent = download.name;
    button.querySelector('.bottom-download-percent')!.textContent =
      download.percentText;
    button.querySelector('.bottom-download-detail')!.textContent =
      download.detail;
    line.style.setProperty('--progress', `${download.progress / 100}`);
  }

  getCollapsedDownload(downloads: DownloadItem[], speed: number) {
    const progress = Math.round(
      downloads.reduce((sum, dl) => sum + (dl.progress || 0), 0) /
        downloads.length,
    );
    const phase = this.getDownloadPhase(downloads[0]);
    const single = downloads.length === 1;

    return {
      name: single
        ? this._getDownloadDisplayName(downloads[0])
        : this.manager.t('statusBar.downloadsCount', {
            count: downloads.length,
          }),
      progress,
      percentText:
        single && phase.busy && progress <= 0 ? phase.label : `${progress}%`,
      detail: this.formatSpeed(speed),
    };
  }

  setMode(
    bottomBar: HTMLElement,
    mode: 'download' | 'conflict' | 'success' | 'error',
  ) {
    bottomBar.classList.remove(
      'download-mode',
      'conflict-mode',
      'success-mode',
      'error-mode',
    );
    bottomBar.classList.add(`${mode}-mode`);
  }

  getCloseButtonHtml() {
    const label = escapeHtml(this.manager.t('common.close'));
    return `
      <button type="button" class="ext-close-btn" data-flip-id="download-close" onclick="window.statusBarManager.downloads.updateExtendedBar('none')" title="${label}" aria-label="${label}">
        <i class="bi bi-chevron-down"></i>
      </button>`;
  }

  buildCard(card: {
    tone?: 'success' | 'danger';
    icon: string;
    badge: string;
    name: string;
    flipId?: string;
    body: string;
  }) {
    const name = escapeHtml(card.name);
    const nameFlipId = card.flipId
      ? this.manager.animations.getDownloadNameFlipKey(card.flipId)
      : 'download-title';
    return `
      <div class="ext-download-card" data-flip-id="download-shell">
        ${this.getCloseButtonHtml()}
        <div class="ext-card-icon-container ${card.tone ? `icon-${card.tone}` : ''}" data-flip-id="download-icon">
          <div class="ext-card-icon">
            <i class="bi ${card.icon}"></i>
          </div>
        </div>
        <div class="ext-card-details" data-flip-id="download-details">
          <div class="ext-download-topline" data-flip-id="download-topline">
            <span class="ext-status-badge ${card.tone ? `badge-${card.tone}` : ''}" data-flip-id="download-badge">${escapeHtml(card.badge)}</span>
          </div>
          <div class="ext-card-header ext-download-header" data-flip-id="download-header">
            <span class="ext-filename" data-flip-id="${nameFlipId}" title="${name}">${name}</span>
          </div>
          ${card.body}
        </div>
      </div>`;
  }

  buildProgressBody(
    progress: number,
    percentText: string,
    speed: string,
    flipId?: string,
  ) {
    return `
      <div class="ext-progress-row" data-flip-id="download-body">
        <div class="ext-progress-container" ${flipId ? `data-flip-id="${this.manager.animations.getDownloadProgressFlipKey(flipId)}"` : ''}>
          <div class="ext-progress-track">
            <div class="ext-progress-fill" style="width: ${progress}%"></div>
          </div>
        </div>
        <span class="ext-percentage">${escapeHtml(percentText)}</span>
      </div>
      <div class="ext-card-meta ext-download-meta" style="display: ${speed ? 'flex' : 'none'}">
        <span class="ext-speed">${escapeHtml(speed)}</span>
      </div>`;
  }

  showResult(
    bottomBar: HTMLElement,
    content: HTMLElement,
    mode: 'success' | 'error',
    render: () => void,
  ) {
    const wasExpanded = bottomBar.classList.contains('expanded');
    const previousMode = this.manager.animations.getIslandMode(bottomBar);

    this.manager.islandSwapUpdate = null;
    delete content.dataset.extendedSignature;
    this.setMode(bottomBar, mode);
    bottomBar.classList.add('expanded');
    content.style.display = 'flex';

    if (wasExpanded && previousMode === 'download') {
      this.manager.animations.renderDownloadCardWithFlip(content, render);
    } else {
      render();
    }

    this.manager.animations.animateExtendedBarEntrance(bottomBar, content);
  }

  completeCardInPlace(
    bottomBar: HTMLElement,
    content: HTMLElement,
    name: string,
  ) {
    const card = content.querySelector<HTMLElement>(
      '.ext-download-card:not(.ext-multi-download-card)',
    );
    const fill = card?.querySelector<HTMLElement>('.ext-progress-fill');
    if (
      !card ||
      !fill ||
      !bottomBar.classList.contains('expanded') ||
      !bottomBar.classList.contains('download-mode')
    ) {
      return false;
    }

    const { animations } = this.manager;
    const find = (selector: string) =>
      card.querySelector<HTMLElement>(selector);

    this.setMode(bottomBar, 'success');
    animations.animateProgressFill(fill, 100);
    animations.animateElementTextChange(
      find('.ext-status-badge'),
      this.manager.t('statusBar.completed'),
    );
    animations.animateElementTextChange(
      find('.ext-filename'),
      name,
      'ext-text-swap',
      280,
    );
    animations.animateElementTextChange(
      find('.ext-percentage'),
      '100%',
      'ext-text-swap',
      280,
    );
    find('.ext-filename')?.setAttribute('title', name);
    find('.ext-status-badge')?.classList.add('badge-success');
    find('.ext-card-icon-container')?.classList.add('icon-success');
    find('.ext-download-meta')?.style.setProperty('display', 'none');

    const icon = find('.ext-card-icon i');
    if (icon) {
      icon.className = 'bi bi-check-circle-fill';
      animations.restartTransientElementAnimation(icon, 'ext-count-bump', 420);
    }
    return true;
  }

  updateExtendedBar(
    update:
      | NoneUpdate
      | SuccessUpdate
      | ErrorUpdate
      | ConflictUpdate
      | DownloadUpdate,
  ) {
    if (typeof update === 'string' && update === 'none') {
      update = { type: 'none' } as NoneUpdate;
    }

    const bottomBar = document.getElementById('main-status-bar');
    if (!bottomBar) return;

    const content = bottomBar.querySelector('.extended-content');
    const enabled = this.manager.isEnhancedStatusBarEnabled();
    const wasExpanded = bottomBar.classList.contains('expanded');
    const previousMode = this.manager.animations.getIslandMode(bottomBar);

    if (update.type === 'none' || !enabled || !content) {
      if (update.type === 'none') {
        this.manager.userDismissedExtendedBar = true;
        this.manager.islandSwapUpdate = null;
      }

      if (bottomBar.classList.contains('expanded')) {
        const finalizeCollapse = () => {
          const hadFocus = !!content?.contains(document.activeElement);
          bottomBar.classList.remove(
            'expanded',
            'download-mode',
            'conflict-mode',
            'success-mode',
            'error-mode',
          );
          if (hadFocus) {
            document
              .querySelector<HTMLElement>('#status-bar-download')
              ?.focus();
          }

          if (content) {
            delete (content as HTMLElement).dataset.extendedSignature;
            (content as HTMLElement).style.display = 'none';
            (content as HTMLElement).replaceChildren();
          }

          setTimeout(() => this.manager.showPendingConflict(), 0);
        };

        if (content) {
          this.manager.animations.animateExtendedBarExit(
            bottomBar,
            content as HTMLElement,
            finalizeCollapse,
          );
        } else {
          finalizeCollapse();
        }
      } else {
        if (content) {
          delete (content as HTMLElement).dataset.extendedSignature;
          (content as HTMLElement).style.display = 'none';
          (content as HTMLElement).replaceChildren();
        }
        this.manager.showPendingConflict();
      }
      return;
    }

    if (update.type === 'download') {
      if (wasExpanded && previousMode === 'conflict') {
        const isSwapping = this.manager.islandSwapUpdate !== null;
        this.manager.islandSwapUpdate = update;
        if (isSwapping) return;

        this.manager.animations.animateExtendedBarExit(
          bottomBar,
          content as HTMLElement,
          () => {
            bottomBar.classList.remove('expanded', 'conflict-mode');
            delete (content as HTMLElement).dataset.extendedSignature;
            (content as HTMLElement).style.display = 'none';
            (content as HTMLElement).replaceChildren();

            setTimeout(() => {
              const nextUpdate = this.manager.islandSwapUpdate;
              this.manager.islandSwapUpdate = null;
              if (nextUpdate && this.manager.hasActiveDownloads) {
                this.updateExtendedBar(nextUpdate);
              }
            }, 0);
          },
        );
        return;
      }

      delete (content as HTMLElement).dataset.extendedSignature;

      this.setMode(bottomBar, 'download');

      if (this.manager.pendingDynamicIsland) {
        return;
      }

      if (!bottomBar.classList.contains('expanded')) {
        bottomBar.classList.add('expanded');
      }

      (content as HTMLElement).style.display = 'flex';

      const downloads = update.downloads || [];
      const isSingle = downloads.length === 1;

      if (isSingle) {
        const dl = downloads[0];
        const progress = Math.round(dl.progress || 0);
        const displayName = this._getDownloadDisplayName(dl);
        const phase = this.getDownloadPhase(dl);
        const phaseText = phase.label;
        const iconClass = phase.icon;
        const speed = phase.busy ? '' : dl.speedText || '';
        const percentText =
          phase.busy && progress <= 0 ? phaseText : `${progress}%`;

        const isActiveDownloadCard = content.querySelector(
          '.ext-download-card .ext-progress-container',
        );
        const isMultiCard = content.querySelector('.ext-multi-download-card');
        const canPatchExistingCard =
          wasExpanded &&
          previousMode === 'download' &&
          isActiveDownloadCard &&
          !isMultiCard;

        if (canPatchExistingCard) {
          const fileNameEl = content.querySelector('.ext-filename');
          const progressFillEl = content.querySelector(
            '.ext-progress-fill',
          ) as HTMLElement;
          const percentageEl = content.querySelector('.ext-percentage');
          const speedEl = content.querySelector('.ext-speed');
          const badgeEl = content.querySelector('.ext-status-badge');
          const iconEl = content.querySelector('.ext-card-icon i');
          const metaEl = content.querySelector(
            '.ext-download-meta',
          ) as HTMLElement;

          if (fileNameEl) {
            fileNameEl.setAttribute('title', displayName);
            this.manager.animations.animateElementTextChange(
              fileNameEl as HTMLElement,
              displayName,
              'ext-text-swap',
              280,
            );
          }
          this.manager.animations.animateProgressFill(progressFillEl, progress);

          if (badgeEl) {
            this.manager.animations.animateElementTextChange(
              badgeEl as HTMLElement,
              phaseText,
            );
          }
          if (iconEl && iconEl.className !== `bi ${iconClass}`) {
            iconEl.className = `bi ${iconClass}`;
          }

          if (percentageEl) {
            this.manager.animations.animateElementTextChange(
              percentageEl as HTMLElement,
              percentText,
              'ext-text-swap',
              280,
            );
          }
          if (speedEl) speedEl.textContent = speed;

          if (metaEl) {
            metaEl.style.display = speed ? 'flex' : 'none';
          }
        } else {
          this.manager.animations.renderDownloadCardWithFlip(
            content as HTMLElement,
            () => {
              content.innerHTML = this.buildCard({
                icon: iconClass,
                badge: phaseText,
                name: displayName,
                flipId: dl.id,
                body: this.buildProgressBody(
                  progress,
                  percentText,
                  speed,
                  dl.id,
                ),
              });
            },
          );
        }
      } else {
        const existingItems = content.querySelectorAll('.ext-multi-dl-item');
        const existingIds = new Set<string>();
        existingItems.forEach((el) => {
          const id = (el as HTMLElement).dataset.dlId;
          if (id) existingIds.add(id);
        });

        const currentIds = new Set(downloads.map((d) => d.id));
        let needsFullRebuild = !content.querySelector(
          '.ext-multi-download-card',
        );

        if (!needsFullRebuild) {
          for (const id of existingIds) {
            if (!currentIds.has(id)) {
              needsFullRebuild = true;
              break;
            }
          }
          for (const id of currentIds) {
            if (!existingIds.has(id)) {
              needsFullRebuild = true;
              break;
            }
          }
        }

        if (needsFullRebuild) {
          if (
            content.querySelector('.ext-multi-download-card') &&
            this.manager.animations.animateMultiDownloadListChanges(
              content as HTMLElement,
              downloads,
            )
          ) {
            // The list update is animated internally without rebuilding the panel.
          } else {
            const itemsHtml = downloads
              .map((dl) => {
                const { progress, displayName, pctText } =
                  this.manager.animations.getMultiDownloadViewData(dl);

                return `
                <div class="ext-multi-dl-item" data-dl-id="${dl.id}" data-flip-id="${this.manager.animations.getDownloadFlipKey(dl.id)}">
                  <div class="ext-multi-dl-info">
                    <span class="ext-multi-dl-name" data-flip-id="${this.manager.animations.getDownloadNameFlipKey(dl.id)}" title="${escapeHtml(displayName)}">${escapeHtml(displayName)}</span>
                    <span class="ext-multi-dl-pct" data-flip-id="${this.manager.animations.getDownloadFlipKey(dl.id)}-pct">${pctText}</span>
                  </div>
                  <div class="ext-multi-dl-bar" data-flip-id="${this.manager.animations.getDownloadProgressFlipKey(dl.id)}">
                    <div class="ext-multi-dl-fill" style="width: ${progress}%"></div>
                  </div>
                </div>`;
              })
              .join('');

            this.manager.animations.renderDownloadCardWithFlip(
              content as HTMLElement,
              () => {
                content.innerHTML = `
            <div class="ext-multi-download-card ext-download-card" data-flip-id="download-shell">
                ${this.getCloseButtonHtml()}
                <div class="ext-card-icon-container" data-flip-id="download-icon">
                    <div class="ext-card-icon">
                        <i class="bi bi-cloud-arrow-down-fill"></i>
                    </div>
                </div>
                <div class="ext-card-details" data-flip-id="download-details">
                    <div class="ext-download-topline" data-flip-id="download-topline">
                        <span class="ext-status-badge" data-flip-id="download-badge">${escapeHtml(this.manager.t('statusBar.downloadsCount', { count: downloads.length }))}</span>
                    </div>
                    <div class="ext-card-header ext-download-header" data-flip-id="download-header">
                        <span class="ext-download-title" data-flip-id="download-title">${escapeHtml(this.manager.t('downloads.activeDownloads'))}</span>
                    </div>
                    <div class="ext-multi-dl-list" data-flip-id="download-body">
                      ${itemsHtml}
                    </div>
                </div>
            </div>
          `;
              },
            );
          }
        } else {
          downloads.forEach((dl) => {
            const itemEl = content.querySelector(
              `.ext-multi-dl-item[data-dl-id="${dl.id}"]`,
            );
            if (!itemEl) return;
            this.manager.animations.updateMultiDownloadItemElement(
              itemEl as HTMLElement,
              dl,
            );
          });

          const badgeEl = content.querySelector('.ext-status-badge');
          if (badgeEl) {
            this.manager.animations.animateElementTextChange(
              badgeEl as HTMLElement,
              this.manager.t('statusBar.downloadsCount', {
                count: downloads.length,
              }),
            );
          }
        }
      }

      this.manager.animations.animateExtendedBarEntrance(
        bottomBar,
        content as HTMLElement,
      );
    } else if (update.type === 'success') {
      const contentEl = content as HTMLElement;
      if (this.completeCardInPlace(bottomBar, contentEl, update.fileName)) {
        this.manager.animations.animateExtendedBarEntrance(
          bottomBar,
          contentEl,
        );
        return;
      }

      this.showResult(bottomBar, contentEl, 'success', () => {
        content.innerHTML = this.buildCard({
          tone: 'success',
          icon: 'bi-check-circle-fill',
          badge: this.manager.t('statusBar.completed'),
          name: update.fileName,
          body: this.buildProgressBody(100, '100%', ''),
        });
      });
    } else if (update.type === 'error') {
      this.showResult(bottomBar, content as HTMLElement, 'error', () => {
        content.innerHTML = this.buildCard({
          tone: 'danger',
          icon: 'bi-x-circle-fill',
          badge: this.manager.t('statusBar.failed'),
          name: update.fileName,
          body: `
            <div class="ext-conflict-message" role="alert">${escapeHtml(update.error)}</div>
            ${update.canRetry ? `<button type="button" class="ext-action-btn">${escapeHtml(this.manager.t('statusBar.retry'))}</button>` : ''}`,
        });

        const retryButton =
          content.querySelector<HTMLButtonElement>('.ext-action-btn');
        retryButton?.addEventListener('click', async () => {
          retryButton.disabled = true;
          await window.downloadManager.retryDownload(update.id);
          retryButton.disabled = false;
        });
      });
    } else if (update.type === 'conflict') {
      if (
        this.manager.hasActiveDownloads ||
        (wasExpanded && previousMode !== 'conflict')
      ) {
        this.manager.pendingConflictUpdate = update;
        return;
      }

      this.manager.islandSwapUpdate = null;
      const contentEl = content as HTMLElement;
      const names = Array.from(
        new Set(
          (window.modManager?.conflictGroups || []).flatMap((group) =>
            group.conflicts.flatMap((conflict) =>
              conflict.mods.map((mod) => mod.name),
            ),
          ),
        ),
      ).join(', ');
      const conflictSignature = `conflict:${update.conflictCount}:${update.modsWithConflictsCount}:${names}`;

      this.setMode(bottomBar, 'conflict');

      if (!bottomBar.classList.contains('expanded')) {
        bottomBar.classList.add('expanded');
      }

      contentEl.style.display = 'flex';

      if (contentEl.dataset.extendedSignature !== conflictSignature) {
        content.innerHTML = `  
          <div class="ext-conflict-card">
              ${this.getCloseButtonHtml()}
              <div class="ext-card-icon-container icon-warning">
                  <div class="ext-card-icon">
                      <i class="bi bi-exclamation-triangle-fill"></i>
                  </div>
              </div>
              <div class="ext-card-details">
                  <div class="ext-card-header">
                       <span class="ext-status-badge badge-warning">${escapeHtml(
                         this.manager.t('statusBar.conflictsDetected', {
                           count: update.conflictCount,
                           plural: update.conflictCount !== 1 ? 's' : '',
                         }),
                       )}</span>
                  </div>
                  ${names ? `<div class="ext-conflict-names" title="${escapeHtml(names)}">${escapeHtml(names)}</div>` : ''}
                  <div class="ext-conflict-footer">
                  <div class="ext-conflict-message">
                      ${escapeHtml(
                        this.manager.t('statusBar.conflictsMods', {
                          count: update.modsWithConflictsCount,
                          plural:
                            update.modsWithConflictsCount !== 1 ? 's' : '',
                        }),
                      )}
                  </div>
                  <button class="ext-action-btn" onclick="window.conflictModalManager.showConflictModal()">
                      ${escapeHtml(this.manager.t('statusBar.resolveConflicts'))}
                  </button>
                  </div>
              </div>
          </div>
        `;
        contentEl.dataset.extendedSignature = conflictSignature;
      }

      this.manager.animations.animateExtendedBarEntrance(
        bottomBar,
        content as HTMLElement,
      );
    }
  }

  checkActiveDownloads() {
    try {
      if (!window.downloadManager) return false;

      if (window.downloadManager.switchTransfer) {
        const transfer = window.downloadManager.switchTransfer;
        const progress = Math.max(
          0,
          Math.min(
            100,
            Math.round(
              transfer.progress ||
                (transfer.totalFiles > 0
                  ? (transfer.transferredCount / transfer.totalFiles) * 100
                  : 0),
            ),
          ),
        );
        const currentMod = transfer.currentMod || 0;
        const totalMods = transfer.totalMods || 0;
        const transferKey = `switch:${transfer.transferMethod}:${transfer.id}`;

        this.manager.hasActiveDownloads = true;

        if (this.manager.lastExtendedBarData !== transferKey) {
          this.manager.userDismissedExtendedBar = false;
          this.manager.lastExtendedBarData = transferKey;
        }

        const isDriveTransfer = transfer.transferMethod === 'drive';
        const isMtpTransfer = transfer.transferMethod === 'mtp';
        const fallbackLabel = isDriveTransfer
          ? this.manager.t('statusBar.copyingToLocalDrive')
          : isMtpTransfer
            ? this.manager.t('statusBar.transferringOverMtp')
            : this.manager.t('statusBar.sendingToSwitch');
        const metaParts: string[] = [];
        if (totalMods > 0) {
          metaParts.push(
            this.manager.t('statusBar.transferMods', {
              current: currentMod,
              total: totalMods,
            }),
          );
        }
        if (transfer.totalFiles > 0) {
          metaParts.push(
            this.manager.t('statusBar.transferFiles', {
              current: transfer.transferredCount,
              total: transfer.totalFiles,
            }),
          );
        }

        this.renderCollapsedDownload({
          name: transfer.currentModName || fallbackLabel,
          progress,
          percentText: `${progress}%`,
          detail: metaParts[0] || '',
        });

        if (this.manager.userDismissedExtendedBar) return true;

        this.updateExtendedBar({
          type: 'download',
          downloads: [
            {
              id: transfer.id,
              fileName:
                transfer.currentFileName ||
                transfer.currentModName ||
                fallbackLabel,
              progress,
              speedText: metaParts.join(' • '),
              phaseLabel: fallbackLabel,
              iconClass: isDriveTransfer
                ? 'bi-device-hdd'
                : isMtpTransfer
                  ? 'bi-usb-drive'
                  : 'bi-cloud-arrow-up-fill',
            },
          ],
        });

        return true;
      }

      const activeDownloadsMap = window.downloadManager.activeDownloads;

      if (!activeDownloadsMap) {
        return false;
      }

      const downloads = Array.from(activeDownloadsMap.values());
      const activeDownloads = downloads.filter(
        (d: any) => d.status === 'downloading' || d.status === 'extracting',
      );

      if (activeDownloads.length > 0) {
        this.manager.hasActiveDownloads = true;

        const downloadIds = activeDownloads
          .map((d: any) => d.id || d.fileName)
          .sort()
          .join(',');
        const dataKey = `download:${downloadIds}`;

        const isNewSet = this.manager.lastExtendedBarData !== dataKey;
        if (isNewSet) {
          this.manager.userDismissedExtendedBar = false;
          this.manager.lastExtendedBarData = dataKey;
        }

        const speedOf = (d: any) =>
          d.status === 'downloading' ? d.speedBytesPerSecond || 0 : 0;
        const dlItems: DownloadItem[] = activeDownloads.map((d: any) => ({
          id: d.id,
          fileName: d.fileName,
          modName: d.modName,
          statusText: d.statusText,
          progress: d.progress || 0,
          speedText: this.formatSpeed(speedOf(d)),
        }));

        this.renderCollapsedDownload(
          this.getCollapsedDownload(
            dlItems,
            activeDownloads.reduce(
              (sum: number, d: any) => sum + speedOf(d),
              0,
            ),
          ),
        );

        if (!this.manager.userDismissedExtendedBar) {
          this.updateExtendedBar({ type: 'download', downloads: dlItems });
        }

        if (isNewSet && this.manager.currentTab === 'downloads') {
          this.manager.refreshStandardStatus();
        }
        return true;
      } else {
        const wasActive = this.manager.hasActiveDownloads;
        this.manager.hasActiveDownloads = false;
        this.renderCollapsedDownload(null);

        const failed = this.manager.failedDownload;
        if (failed) {
          this.manager.failedDownload = null;
          this.manager.userDismissedExtendedBar = false;
          this.manager.lastExtendedBarData = null;
          this.updateExtendedBar({ type: 'error', ...failed });
          this.manager.refreshStandardStatus();
          return false;
        }

        if (wasActive) {
          const completed = window.downloadManager.completedDownloads || [];
          if (completed.length > 0) {
            const last = completed[0];
            if (
              Date.now() - (last.endTime || 0) < 5000 &&
              this.manager.lastHandledSuccessId !== last.id
            ) {
              this.manager.lastHandledSuccessId = last.id; // Mark this download as handled for success UI
              this.manager.userDismissedExtendedBar = false; // Always show success
              this.updateExtendedBar({
                type: 'success',
                fileName: last.modName || last.fileName,
              });

              this.manager.refreshStandardStatus(); // Update the background text instantly

              setTimeout(() => {
                const bottomBar = document.getElementById('main-status-bar');
                if (bottomBar && bottomBar.classList.contains('success-mode')) {
                  this.updateExtendedBar({ type: 'none' });
                }
              }, 2000);

              return false;
            }
          }
        }

        if (wasActive) {
          this.updateExtendedBar({ type: 'none' });
          this.manager.refreshStandardStatus();
        } else {
          const bottomBar = document.getElementById('main-status-bar');
          if (
            bottomBar &&
            bottomBar.classList.contains('expanded') &&
            bottomBar.classList.contains('download-mode')
          ) {
            this.updateExtendedBar({ type: 'none' });
          }
        }

        return false;
      }
    } catch (e) {
      return false;
    }
  }

  formatBytes(bytes) {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + ' ' + sizes[i];
  }

  formatSpeed(bytesPerSecond) {
    if (!bytesPerSecond || bytesPerSecond === 0) return '';
    return this.formatBytes(bytesPerSecond) + '/s';
  }
}
