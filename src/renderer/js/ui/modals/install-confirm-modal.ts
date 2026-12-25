export {};
(function () {
  const M = window.ModalManagerClass;
  if (!M) {
    console.error('[install-confirm-modal] ModalManagerClass not found');
    return;
  }
  const transientAnimationTimers = new WeakMap<
    HTMLElement,
    ReturnType<typeof setTimeout>
  >();

  function restartTransientAnimation(
    element: HTMLElement | null,
    className: string,
    duration = 420,
  ) {
    if (!element) return;

    const existingTimeout = transientAnimationTimers.get(element);
    if (existingTimeout) {
      clearTimeout(existingTimeout);
    }

    element.classList.remove(className);
    if (document.body.classList.contains('no-animations')) {
      return;
    }

    void element.offsetWidth;
    element.classList.add(className);

    const effectiveDuration = document.body.classList.contains(
      'reduced-animations',
    )
      ? Math.min(duration, 220)
      : duration;

    const timeout = setTimeout(() => {
      element.classList.remove(className);
      transientAnimationTimers.delete(element);
    }, effectiveDuration);

    transientAnimationTimers.set(element, timeout);
  }

  function setAnimatedText(
    element: HTMLElement | null,
    nextText: string,
    className = 'install-count-bump',
    duration = 420,
  ) {
    if (!element) return;

    const previousText = element.textContent ?? '';
    element.textContent = nextText;

    if (previousText !== nextText) {
      restartTransientAnimation(element, className, duration);
    }
  }

  function syncStackCardMotion(
    card: HTMLElement,
    stackIndex: number,
    stackKey: string,
    isNew: boolean,
  ) {
    const previousKey = card.dataset.stackKey ?? '';
    const previousIndex = card.dataset.stackIndex ?? '';

    card.classList.remove('install-stack-card-1', 'install-stack-card-2');
    card.classList.add(`install-stack-card-${stackIndex}`);
    card.dataset.stackKey = stackKey;
    card.dataset.stackIndex = `${stackIndex}`;

    if (isNew) {
      restartTransientAnimation(card, 'install-stack-card-enter', 520);
      return;
    }

    if (
      previousKey &&
      (previousKey !== stackKey || previousIndex !== `${stackIndex}`)
    ) {
      restartTransientAnimation(card, 'install-stack-card-shift', 560);
    }
  }

  function createInstallFlight(modal: HTMLElement) {
    const rect = modal.getBoundingClientRect();
    const ghost = modal.cloneNode(true) as HTMLElement;
    ghost.removeAttribute('id');
    ghost.classList.remove(
      'closing',
      'install-slide-out-top-right',
      'install-slide-in-right',
    );
    ghost.classList.add('install-confirm-flight-ghost');
    ghost.style.display = 'flex';
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;

    const shell = document.createElement('div');
    shell.className = 'install-flight-shell';
    shell.appendChild(ghost);
    document.body.appendChild(shell);
    return { shell, ghost, rect };
  }

  function getInstallOriginRect() {
    const origin = window.modalManager.installOrigin;
    window.modalManager.installOrigin = null;

    if (origin && Date.now() - origin.time < 10000) {
      const rect = origin.element.getBoundingClientRect();
      if (rect.width > 0 && rect.bottom > 0 && rect.top < window.innerHeight) {
        return rect;
      }
    }

    const barRect = document
      .getElementById('main-status-bar')
      ?.getBoundingClientRect();
    return (
      barRect && new DOMRect(barRect.left + 120, barRect.top - 20, 180, 40)
    );
  }

  function animateInstallModalEntrance(modal: HTMLElement) {
    const origin = getInstallOriginRect();
    const animations = window.statusBarManager?.animations;
    if (
      !origin ||
      !animations ||
      document.body.classList.contains('no-animations') ||
      document.body.classList.contains('reduced-animations')
    ) {
      return;
    }

    const deltaX = origin.left + origin.width / 2 - window.innerWidth / 2;
    const deltaY = origin.top + origin.height / 2 - window.innerHeight / 2;
    const scale = origin.width / modal.offsetWidth;
    const inset = Math.max(0, (modal.offsetHeight - origin.height / scale) / 2);

    modal.animate(
      {
        transform: [
          `translate(calc(-50% + ${deltaX}px), calc(-50% + ${deltaY}px)) scale(${scale})`,
          'translate(-50%, -50%) scale(1)',
        ],
        clipPath: [
          `inset(${inset}px 0px round ${8 / scale}px)`,
          'inset(-80px -80px round 16px)',
        ],
      },
      { duration: 800, easing: animations.getSpringEasing(0.8, 0.46, 0.8) },
    );
    modal.animate(
      { opacity: [0, 1], filter: ['blur(12px)', 'blur(0px)'] },
      { duration: 280, easing: 'ease-out' },
    );
  }

  M.prototype.openInstallConfirmModal = async function (
    url,
    downloadId,
    modId,
    modType = 'Mod',
  ) {
    this.installQueue.push({ url, downloadId, modId, modType });

    if (this.installQueue.length === 1) {
      await this._showInstallModal();
    } else {
      this.installOrigin = null;
      this._updateInstallQueueUI();
    }
  };

  M.prototype._showInstallModal = async function () {
    const item = this.installQueue[0];
    if (!item) return;

    const urlDisplay = document.querySelector<HTMLElement>(
      '#install-url-display',
    );
    if (urlDisplay) {
      urlDisplay.textContent = item.url;
    }

    const modal = document.querySelector<HTMLElement>('#install-confirm-modal');
    if (modal) {
      modal.classList.remove('closing');
      this.showOverlay();
      modal.style.display = 'block';
    }

    const previewContainer = document.querySelector<HTMLElement>(
      '#install-preview-container',
    );
    if (previewContainer) {
      previewContainer.style.display =
        item.modType === 'Sound' ? 'none' : 'flex';
    }

    if (modal && !modal.classList.contains('install-slide-in-right')) {
      animateInstallModalEntrance(modal);
    }

    const previewImage = document.querySelector<HTMLImageElement>(
      '#install-preview-image',
    );
    const previewLoading = document.querySelector<HTMLElement>(
      '.install-preview-loading',
    );

    if (previewImage) {
      previewImage.src = '';
      previewImage.style.display = 'none';
      previewImage.classList.remove('loaded');
    }
    if (previewLoading) {
      previewLoading.style.display = 'flex';
    }

    if (
      item.modId &&
      item.modType !== 'Sound' &&
      window.electronAPI?.fetchGameBananaPreview
    ) {
      try {
        const result = await window.electronAPI.fetchGameBananaPreview(
          item.modId,
        );
        if (result.success && result.imageUrl) {
          previewImage!.onload = () => {
            previewImage!.classList.add('loaded');
            if (previewLoading) previewLoading.style.display = 'none';
          };
          previewImage!.src = result.imageUrl;
          previewImage!.style.display = 'block';
        } else {
          if (previewLoading) previewLoading.style.display = 'none';
        }
      } catch (error) {
        console.error('[_showInstallModal] Failed to fetch preview:', error);
        if (previewLoading) previewLoading.style.display = 'none';
      }
    } else if (item.modType === 'Sound') {
      if (previewLoading) previewLoading.style.display = 'none';
    }

    this._updateInstallQueueUI();
  };

  M.prototype._updateInstallQueueUI = function () {
    const modal = document.querySelector<HTMLElement>('#install-confirm-modal');
    if (!modal) return;

    const total = this.installQueue.length;

    let badge = modal.querySelector<HTMLElement>('.install-queue-badge');
    if (total > 1) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'install-queue-badge';
        const header = modal.querySelector('.modal-header h3');
        if (header) header.appendChild(badge);
      }
      setAnimatedText(badge, `1 / ${total}`);
      badge.style.display = 'inline-flex';
    } else if (badge) {
      badge.style.display = 'none';
    }

    let cancelAllBtn = modal.querySelector<HTMLElement>(
      '#install-cancel-all-btn',
    );
    if (total > 1) {
      if (cancelAllBtn) cancelAllBtn.style.display = 'inline-flex';
    } else if (cancelAllBtn) {
      cancelAllBtn.style.display = 'none';
    }

    const existingCards = Array.from(
      document.querySelectorAll('.install-stack-card'),
    );

    if (total > 1) {
      const cardsToShow = Math.min(total - 1, 2);

      for (let i = cardsToShow; i < existingCards.length; i++) {
        existingCards[i].remove();
      }

      for (let i = 1; i <= cardsToShow; i++) {
        const item = this.installQueue[i];
        if (!item) continue;

        let card = document.querySelector(
          `.install-stack-card-${i}`,
        ) as HTMLElement;
        let isNew = false;
        if (!card) {
          card = modal.cloneNode(true) as HTMLElement;
          card.removeAttribute('id');
          card.className = 'modal install-stack-card';
          modal.parentElement?.insertBefore(card, modal);
          isNew = true;
        }

        syncStackCardMotion(card, i, item.downloadId || item.url, isNew);

        const urlDisplay = card.querySelector('.install-url-display');
        if (urlDisplay) urlDisplay.textContent = item.url;

        const cardBadge = card.querySelector('.install-queue-badge');
        if (cardBadge) {
          setAnimatedText(cardBadge as HTMLElement, `${i + 1} / ${total}`);
        }

        const cardPreviewContainer = card.querySelector(
          '.install-preview-container',
        ) as HTMLElement;
        const cardPreviewImage = card.querySelector(
          '.install-preview-image',
        ) as HTMLImageElement;
        const cardPreviewLoading = card.querySelector(
          '.install-preview-loading',
        ) as HTMLElement;

        if (cardPreviewContainer) {
          cardPreviewContainer.style.display =
            item.modType === 'Sound' ? 'none' : 'flex';
        }
        if (isNew) {
          if (cardPreviewImage) {
            cardPreviewImage.src = '';
            cardPreviewImage.style.display = 'none';
            cardPreviewImage.classList.remove('loaded');
            cardPreviewImage.removeAttribute('id');
          }
          if (cardPreviewLoading) {
            cardPreviewLoading.style.display = 'flex';
          }

          if (
            item.modId &&
            item.modType !== 'Sound' &&
            window.electronAPI?.fetchGameBananaPreview
          ) {
            window.electronAPI
              .fetchGameBananaPreview(item.modId)
              .then((result) => {
                if (result.success && result.imageUrl) {
                  cardPreviewImage.onload = () => {
                    cardPreviewImage.classList.add('loaded');
                    if (cardPreviewLoading)
                      cardPreviewLoading.style.display = 'none';
                  };
                  cardPreviewImage.src = result.imageUrl;
                  cardPreviewImage.style.display = 'block';
                } else {
                  if (cardPreviewLoading)
                    cardPreviewLoading.style.display = 'none';
                }
              })
              .catch(() => {
                if (cardPreviewLoading)
                  cardPreviewLoading.style.display = 'none';
              });
          }
        }
      }
    } else {
      existingCards.forEach((c) => c.remove());
    }
  };

  M.prototype._clearInstallQueueUI = function () {
    const modal = document.querySelector<HTMLElement>('#install-confirm-modal');
    if (modal) {
      const badge = modal.querySelector<HTMLElement>('.install-queue-badge');
      if (badge) badge.style.display = 'none';

      const cancelAllBtn = modal.querySelector<HTMLElement>(
        '#install-cancel-all-btn',
      );
      if (cancelAllBtn) cancelAllBtn.style.display = 'none';
    }

    document.querySelectorAll('.install-stack-card').forEach((c) => c.remove());
  };

  M.prototype._resetInstallPreview = function () {
    const previewContainer = document.querySelector<HTMLElement>(
      '#install-preview-container',
    );
    const previewImage = document.querySelector<HTMLImageElement>(
      '#install-preview-image',
    );
    const previewLoading = document.querySelector<HTMLElement>(
      '.install-preview-loading',
    );

    if (previewContainer) previewContainer.style.display = 'flex';
    if (previewImage) {
      previewImage.src = '';
      previewImage.style.display = 'none';
      previewImage.classList.remove('loaded');
    }
    if (previewLoading) previewLoading.style.display = 'flex';
  };

  M.prototype.closeInstallConfirmModal = function () {
    this._clearInstallQueueUI();
    this._removeBubble();

    this.closeModal('install-confirm-modal', {
      onModalClosed: () => {
        this._resetInstallPreview();
      },
    });

    this.installQueue = [];
    this.confirmedInstalls = [];
  };

  M.prototype._getOrCreateBubble = function (): HTMLElement {
    let bubble = document.querySelector<HTMLElement>('#install-confirm-bubble');
    if (!bubble) {
      bubble = document.createElement('div');
      bubble.id = 'install-confirm-bubble';
      bubble.className = 'install-confirm-bubble';
      bubble.textContent = '0';
      document.body.appendChild(bubble);
    }
    return bubble;
  };

  M.prototype._advanceInstallQueue = function (useDynamicIsland = false) {
    this.installQueue.shift();

    if (this.installQueue.length > 0) {
      const modal = document.querySelector<HTMLElement>(
        '#install-confirm-modal',
      );
      if (!modal) {
        this._showInstallModal();
        return;
      }

      const noAnimations = document.body.classList.contains('no-animations');

      const bubble = this._getOrCreateBubble();
      bubble.style.display = 'flex';

      if (useDynamicIsland) {
        const count = this.confirmedInstalls
          ? this.confirmedInstalls.length
          : 0;
        setAnimatedText(bubble, `${count}`, 'install-bubble-pop', 420);
      }

      if (noAnimations) {
        modal.style.display = 'none';
        this._showInstallModal();
        return;
      }

      const reducedAnimations =
        document.body.classList.contains('reduced-animations');
      const slideOutDuration = reducedAnimations ? 220 : 420;
      const slideInDuration = reducedAnimations ? 260 : 520;

      modal.classList.add('install-slide-out-top-right');

      setTimeout(() => {
        modal.style.display = 'none';
        modal.classList.remove('install-slide-out-top-right');
        modal.classList.add('install-slide-in-right');
        this._showInstallModal();

        setTimeout(() => {
          modal.classList.remove('install-slide-in-right');
          modal.getAnimations().forEach((animation) => animation.finish());
        }, slideInDuration);
      }, slideOutDuration);
    } else {
      this._clearInstallQueueUI();

      if (
        useDynamicIsland &&
        this.confirmedInstalls &&
        this.confirmedInstalls.length > 0
      ) {
        this._launchAllConfirmedInstalls();
        this._animateModalToStatusBar();
        this._animateBubbleToStatusBar();
      } else {
        this._removeBubble();
        this.closeModal('install-confirm-modal', {
          onModalClosed: () => {
            this._resetInstallPreview();
          },
        });
      }
    }
  };

  M.prototype._removeBubble = function () {
    const bubble = document.querySelector<HTMLElement>(
      '#install-confirm-bubble',
    );
    if (bubble) bubble.remove();
  };

  M.prototype._animateBubbleToStatusBar = function () {
    const bubble = document.querySelector<HTMLElement>(
      '#install-confirm-bubble',
    );
    const statusBar = document.getElementById('main-status-bar');
    if (!bubble || !statusBar) {
      this._removeBubble();
      return;
    }

    const gsapRef = window.gsap;
    if (!gsapRef) {
      this._removeBubble();
      return;
    }

    const statusBarRect = statusBar.getBoundingClientRect();
    const bubbleRect = bubble.getBoundingClientRect();
    const reducedAnimations =
      document.body.classList.contains('reduced-animations');
    const targetLeft =
      statusBarRect.left + Math.min(statusBarRect.width * 0.34, 190);
    const targetTop =
      statusBarRect.top + statusBarRect.height / 2 - bubbleRect.height / 2;
    const deltaX = targetLeft - bubbleRect.left;
    const deltaY = targetTop - bubbleRect.top;

    gsapRef.set(bubble, {
      left: bubbleRect.left,
      top: bubbleRect.top,
      right: 'auto',
      x: 0,
      y: 0,
      transformOrigin: 'center center',
      filter: 'blur(0px)',
    });

    const tl = gsapRef.timeline({
      onComplete: () => {
        bubble.remove();
      },
    });

    tl.to(bubble, {
      duration: reducedAnimations ? 0.12 : 0.18,
      scale: reducedAnimations ? 1.04 : 1.1,
      ease: 'power2.out',
    });

    tl.to(bubble, {
      duration: reducedAnimations ? 0.24 : 0.4,
      x: deltaX,
      y: deltaY - (reducedAnimations ? 2 : 10),
      scale: reducedAnimations ? 0.5 : 0.38,
      opacity: reducedAnimations ? 0.36 : 0.2,
      filter: reducedAnimations ? 'blur(1px)' : 'blur(4px)',
      ease: 'power2.in',
    });

    tl.to(bubble, {
      duration: reducedAnimations ? 0.12 : 0.18,
      y: deltaY,
      scale: 0.16,
      opacity: 0,
      filter: reducedAnimations ? 'blur(5px)' : 'blur(10px)',
      ease: 'power3.in',
    });
  };

  M.prototype._launchAllConfirmedInstalls = function () {
    if (!this.confirmedInstalls) return;

    for (const item of this.confirmedInstalls) {
      if (window.electronAPI?.confirmProtocolInstall) {
        window.electronAPI
          .confirmProtocolInstall(item.url, item.downloadId)
          .catch((error) => {
            console.error(
              '[_launchAllConfirmedInstalls] Error confirming install:',
              error,
            );
            if (window.toastManager) {
              window.toastManager.error('toasts.failedToStartInstallation');
            }
          });
      }
    }

    this.confirmedInstalls = [];
  };

  M.prototype._animateModalToStatusBar = function () {
    const modal = document.querySelector<HTMLElement>('#install-confirm-modal');
    const statusBar = document.getElementById('main-status-bar');
    const manager = window.statusBarManager;
    if (
      !modal ||
      !statusBar ||
      !manager ||
      document.body.classList.contains('no-animations') ||
      document.body.classList.contains('reduced-animations')
    ) {
      this.closeModal('install-confirm-modal', {
        onModalClosed: () => this._resetInstallPreview(),
      });
      return;
    }

    manager.pendingDynamicIsland = true;
    manager.downloads.updateExtendedBar({ type: 'none' });

    const { shell, ghost, rect } = createInstallFlight(modal);
    modal.style.display = 'none';
    this._resetInstallPreview();
    this.hideOverlay();

    const barRect = statusBar.getBoundingClientRect();
    const target = { width: 420, height: 105, bottom: barRect.top + 2 };
    const fly = (keyframes: PropertyIndexedKeyframes, response: number) =>
      shell.animate(keyframes, {
        duration: 700,
        easing: manager.animations.getSpringEasing(0.7, response, 1),
        fill: 'forwards',
      });

    fly(
      {
        left: [`${rect.left}px`, `${barRect.left}px`],
        width: [`${rect.width}px`, `${target.width}px`],
      },
      0.44,
    );
    fly(
      {
        top: [`${rect.top}px`, `${target.bottom - target.height}px`],
        height: [`${rect.height}px`, `${target.height}px`],
        borderRadius: ['16px', '0 14px 0 0'],
      },
      0.36,
    );
    ghost.animate(
      {
        opacity: [1, 0],
        scale: [1, target.width / rect.width],
        filter: ['blur(0px)', 'blur(10px)'],
      },
      { duration: 340, easing: 'ease-out', fill: 'forwards' },
    );

    setTimeout(() => {
      manager.pendingDynamicIsland = false;
      manager.userDismissedExtendedBar = false;
      manager.animations.panelLanding = true;
      manager.downloads.checkActiveDownloads();
      manager.animations.panelLanding = false;

      const landed = statusBar.classList.contains('panel-open');
      shell
        .animate(
          landed
            ? { opacity: [1, 0] }
            : {
                opacity: [1, 0],
                translate: ['0 0', `0 ${target.height}px`],
                clipPath: ['inset(0)', 'inset(0 0 100% 0)'],
              },
          {
            duration: landed ? 180 : 260,
            easing: 'ease-out',
            fill: 'forwards',
          },
        )
        .finished.then(() => shell.remove());
    }, 420);
  };

  M.prototype.confirmInstall = function () {
    const item = this.installQueue[0];
    if (!item) return;

    if (!this.confirmedInstalls) this.confirmedInstalls = [];
    this.confirmedInstalls.push(item);

    this._advanceInstallQueue(true);
  };

  M.prototype.cancelInstallConfirm = function () {
    const item = this.installQueue[0];
    if (item && window.electronAPI?.cancelProtocolInstall) {
      window.electronAPI.cancelProtocolInstall(item.downloadId);
    }
    this._advanceInstallQueue();
  };

  M.prototype.cancelAllInstalls = function () {
    for (const item of this.installQueue) {
      if (window.electronAPI?.cancelProtocolInstall) {
        window.electronAPI.cancelProtocolInstall(item.downloadId);
      }
    }

    if (this.confirmedInstalls) {
      for (const item of this.confirmedInstalls) {
        if (window.electronAPI?.cancelProtocolInstall) {
          window.electronAPI.cancelProtocolInstall(item.downloadId);
        }
      }
      this.confirmedInstalls = [];
    }

    this.closeInstallConfirmModal();
  };
})();
