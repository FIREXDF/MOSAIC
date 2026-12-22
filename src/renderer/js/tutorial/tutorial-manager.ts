type TutorialPlacement = 'center' | 'right' | 'left' | 'top' | 'bottom';

type TutorialStep = {
  title: string;
  description?: string;
  target?: string;
  requiredTab?: string;
  placement?: TutorialPlacement;
  kind?: 'language' | 'install';
};

type TutorialGuideProgress = {
  stepTitle?: string;
};

class TutorialManager {
  currentStep: number;
  resumedStep: number | null;
  tutorialShown: boolean;
  overlay: HTMLElement | null;
  pendingInAppAfterSetup: boolean;
  guideTimer: number | null;
  installDownloadStarted: boolean;
  installConfirmClicked: boolean;
  steps: TutorialStep[];

  constructor() {
    this.currentStep = 0;
    this.resumedStep = null;
    this.tutorialShown = false;
    this.overlay = null;
    this.pendingInAppAfterSetup = false;
    this.guideTimer = null;
    this.installDownloadStarted = false;
    this.installConfirmClicked = false;
    this.steps = [
      {
        kind: 'language',
        title: 'welcome',
        description: 'choose_your_language',
      },
      {
        title: 'sidebar',
        description: 'sidebar_text',
        target: '.sidebar',
        placement: 'right',
      },
      {
        title: 'mods',
        description: 'mods_text',
        requiredTab: 'tools',
        target: '#mod-list',
        placement: 'right',
      },
      {
        title: 'plugins',
        description: 'plugins_text',
        requiredTab: 'plugins',
        target: '#tab-plugins .top-inputs',
        placement: 'bottom',
      },
      {
        title: 'characters',
        description: 'characters_text',
        requiredTab: 'characters',
        target: '.characters-top-bar',
        placement: 'bottom',
      },
      {
        kind: 'install',
        title: 'install_a_mod',
      },
      {
        title: 'tutorial_complete',
        description: 'tutorial_complete_text',
      },
    ];
  }

  async initialize() {
    if (window.electronAPI?.onTutorialWindowClosed) {
      window.electronAPI.onTutorialWindowClosed(() => {
        if (!this.pendingInAppAfterSetup) return;
        this.pendingInAppAfterSetup = false;
        setTimeout(() => this.showInApp(), 600);
      });
    }
  }

  async openTutorialWindow() {
    try {
      if (window.electronAPI?.openTutorialWindow) {
        await window.electronAPI.openTutorialWindow();
      }
    } catch (error) {
      console.error('Failed to open tutorial window:', error);
    }
  }

  show() {
    this.close();
    this.pendingInAppAfterSetup = true;
    this.openTutorialWindow();
  }

  async showInApp() {
    if (this.overlay) return;
    this.currentStep = 0;
    this.resumedStep = null;
    try {
      const progress = (await window.electronAPI?.store.get(
        'tutorial.guideProgress',
      )) as TutorialGuideProgress | null;
      const savedIndex = this.steps.findIndex(
        (step) => step.title === progress?.stepTitle,
      );
      if (savedIndex > 0) {
        this.currentStep = savedIndex;
        while (
          this.currentStep > 0 &&
          this.shouldSkipStep(this.steps[this.currentStep])
        ) {
          this.currentStep--;
        }
        this.resumedStep = this.currentStep;
      }
    } catch (error) {
      console.error('Could not restore guide progress:', error);
    }
    this.createOverlay();
    await this.renderStep();
  }

  async saveProgress() {
    if (!this.overlay || !window.electronAPI?.store) return;
    try {
      const result = await window.electronAPI.store.set(
        'tutorial.guideProgress',
        { stepTitle: this.steps[this.currentStep].title },
      );
      if (!result.success)
        console.error('Could not save guide progress:', result);
    } catch (error) {
      console.error('Could not save guide progress:', error);
    }
  }

  createOverlay() {
    if (this.overlay) {
      this.overlay.remove();
    }

    this.overlay = document.createElement('div');
    this.overlay.className = 'tutorial-guide-overlay show';
    this.overlay.innerHTML = `
<div class="tutorial-guide-scrim"></div>
<div class="tutorial-guide-spotlight" hidden></div>
<section class="tutorial-guide-panel" id="tutorial-guide-panel" role="dialog" aria-labelledby="tutorial-title" aria-live="polite">
  <button class="modal-close tutorial-guide-close" id="tutorial-close" aria-label="Close tutorial">
    <i class="bi bi-x"></i>
  </button>
  <div class="tutorial-guide-count" id="tutorial-count"></div>
  <p class="tutorial-guide-resume" id="tutorial-resume-message" role="status" hidden></p>
  <h2 id="tutorial-title"></h2>
  <p id="tutorial-description"></p>
  <div class="custom-select tutorial-guide-language" id="tutorial-language" hidden>
    <button type="button" class="custom-select-trigger" aria-labelledby="tutorial-description tutorial-language-value">
      <span class="selected-value" id="tutorial-language-value"></span>
      <i class="bi bi-chevron-down"></i>
    </button>
    <div class="custom-select-dropdown"></div>
  </div>
  <div class="tutorial-guide-actions">
    <button class="modal-btn modal-btn-cancel" id="tutorial-prev"></button>
    <button class="modal-btn" id="tutorial-next"></button>
  </div>
</section>
`;

    document.body.appendChild(this.overlay);
    this.attachEventListeners();
    this.guideTimer = window.setInterval(() => {
      if (!this.overlay) return;
      this.updateNextState();
      this.positionGuide();
    }, 500);
  }

  attachEventListeners() {
    this.overlay
      ?.querySelector<HTMLElement>('#tutorial-close')
      ?.addEventListener('click', () => this.close());
    this.overlay
      ?.querySelector<HTMLElement>('#tutorial-prev')
      ?.addEventListener('click', () => this.previousStep());
    this.overlay
      ?.querySelector<HTMLElement>('#tutorial-next')
      ?.addEventListener('click', () => this.nextStep());

    const language =
      this.overlay?.querySelector<HTMLElement>('#tutorial-language');
    language
      ?.querySelector<HTMLElement>('.custom-select-trigger')
      ?.addEventListener('click', () => {
        this.renderLanguageOptions();
        language.classList.toggle('open');
      });

    window.addEventListener('resize', () => this.positionGuide());
    document.addEventListener('click', (event) => {
      if (!this.overlay) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest?.('#tutorial-language')) {
        this.overlay
          .querySelector('#tutorial-language')
          ?.classList.remove('open');
      }
      if (target?.closest?.('#install-confirm-modal .modal-btn-primary')) {
        this.installConfirmClicked = true;
      }
      setTimeout(() => {
        this.updateNextState();
        this.positionGuide();
      }, 80);
    });
  }

  renderLanguageOptions() {
    const dropdown = this.overlay?.querySelector<HTMLElement>(
      '#tutorial-language .custom-select-dropdown',
    );
    if (!dropdown) return;
    const current = window.i18n.getCurrentLocale();
    dropdown.replaceChildren(
      ...window.i18n.getAvailableLocales().map((locale) => {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'custom-select-option';
        option.classList.toggle('active', locale === current);
        const label = document.createElement('span');
        label.textContent = window.i18n.getLocaleName(locale);
        option.appendChild(label);
        const percent = window.i18n.localeProgress[locale];
        if (percent !== undefined) {
          const progress = document.createElement('span');
          progress.className = 'language-progress';
          progress.textContent = `${percent}%`;
          option.appendChild(progress);
        }
        option.addEventListener('click', async () => {
          dropdown.parentElement?.classList.remove('open');
          await window.i18n.changeLocale(locale);
          await this.renderStep();
        });
        return option;
      }),
    );
  }

  async renderStep() {
    if (!this.overlay) return;

    const step = this.steps[this.currentStep];
    if (this.currentStep !== this.resumedStep) this.resumedStep = null;
    if (step.kind === 'install') {
      this.installConfirmClicked = false;
      this.installDownloadStarted = false;
    }
    const resumeMessage = this.overlay.querySelector<HTMLElement>(
      '#tutorial-resume-message',
    );
    if (resumeMessage) {
      resumeMessage.hidden = this.currentStep !== this.resumedStep;
      resumeMessage.textContent = window.i18n.t('tutorial.resumeMessage');
    }

    const title = this.overlay.querySelector<HTMLElement>('#tutorial-title');
    const count = this.overlay.querySelector<HTMLElement>('#tutorial-count');
    const language =
      this.overlay.querySelector<HTMLElement>('#tutorial-language');
    const prevBtn =
      this.overlay.querySelector<HTMLButtonElement>('#tutorial-prev');

    if (title) title.textContent = this.guideText(step.title);
    if (count) {
      count.textContent = `${this.currentStep + 1} / ${this.steps.length}`;
    }
    if (language) {
      language.hidden = step.kind !== 'language';
      language.querySelector<HTMLElement>('.selected-value')!.textContent =
        window.i18n.getLocaleName(window.i18n.getCurrentLocale());
    }
    if (prevBtn) {
      prevBtn.textContent = this.guideText('back');
      prevBtn.style.visibility = this.currentStep === 0 ? 'hidden' : 'visible';
    }

    this.updateNextState();
    this.positionGuide();
    await this.saveProgress();
  }

  updateNextState() {
    if (!this.overlay) return;
    const step = this.steps[this.currentStep];
    const nextBtn =
      this.overlay.querySelector<HTMLButtonElement>('#tutorial-next');
    const description = this.overlay.querySelector<HTMLElement>(
      '#tutorial-description',
    );
    if (!nextBtn || !description) return;

    const installing = step.kind === 'install';
    if (installing && this.isInstallDownloadComplete()) {
      void this.nextStep();
      return;
    }

    const waitingForTab = this.isWaitingForTab(step);
    const tab = this.guideText(this.tabLabel(step.requiredTab));

    if (waitingForTab) {
      description.textContent = this.guideText('click_the_tab_to_continue', {
        tab,
      });
      nextBtn.textContent = `${this.guideText('click')} ${tab}`;
    } else if (installing) {
      description.textContent = this.guideText(
        `install_${this.installPhase()}_text`,
      );
      nextBtn.textContent = this.guideText('skip');
    } else {
      description.textContent = this.guideText(step.description!);
      nextBtn.textContent = this.guideText(
        this.currentStep === this.steps.length - 1 ? 'finish' : 'next',
      );
    }

    nextBtn.disabled = waitingForTab;
    nextBtn.classList.toggle('modal-btn-primary', !installing);
    nextBtn.classList.toggle('modal-btn-cancel', installing);
  }

  tabLabel(tab?: string) {
    return tab === 'tools' ? 'mods' : tab || '';
  }

  installPhase() {
    if (this.queryFirstVisible('#install-confirm-modal')) return 'confirm';
    return this.installConfirmClicked || this.installDownloadStarted
      ? 'download'
      : 'link';
  }

  isInstallDownloadComplete() {
    const active = this.hasActiveDownloadStatus();
    if (active) {
      this.installDownloadStarted = true;
      return false;
    }

    return this.installDownloadStarted;
  }

  hasActiveDownloadStatus() {
    const statusManager = window.statusBarManager;
    if (statusManager?.hasActiveDownloads) return true;

    const bottomBar = document.querySelector<HTMLElement>('#main-status-bar');
    if (
      bottomBar?.classList.contains('download-mode') ||
      bottomBar?.querySelector('.status-downloading') ||
      bottomBar?.querySelector('.ext-progress-fill')
    ) {
      return true;
    }

    return false;
  }

  guideText(key: string, params: Record<string, string> = {}) {
    return key ? window.i18n.t(`tutorialGuide.${key}`, params) : '';
  }

  isWaitingForTab(step: TutorialStep) {
    if (!step.requiredTab) return false;
    return !document
      .querySelector<HTMLElement>(
        `.sidebar-btn[data-tab="${step.requiredTab}"]`,
      )
      ?.classList.contains('active');
  }

  queryFirstVisible(selectorList: string) {
    const selectors = selectorList
      .split(',')
      .map((selector) => selector.trim())
      .filter(Boolean);

    for (const selector of selectors) {
      const elements = Array.from(
        document.querySelectorAll<HTMLElement>(selector),
      );
      const visible = elements.find((element) => this.isVisible(element));
      if (visible) return visible;
    }

    return null;
  }

  isVisible(element: HTMLElement) {
    const style = window.getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return (
      style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      Number(style.opacity || '1') !== 0 &&
      rect.width > 0 &&
      rect.height > 0
    );
  }

  shouldSkipStep(step: TutorialStep) {
    if (
      step.requiredTab &&
      !document.querySelector(`.sidebar-btn[data-tab="${step.requiredTab}"]`)
    ) {
      return true;
    }
    return false;
  }

  currentTarget(step: TutorialStep): {
    selector?: string;
    placement: TutorialPlacement;
  } {
    if (this.isWaitingForTab(step)) {
      return {
        selector: `.sidebar-btn[data-tab="${step.requiredTab}"]`,
        placement: 'right',
      };
    }
    if (step.kind === 'install') {
      const phase = this.installPhase();
      if (phase === 'confirm') {
        return {
          selector: '#install-confirm-modal .modal-btn-primary',
          placement: 'right',
        };
      }
      if (phase === 'download') {
        return {
          selector: '.bottom-bar.expanded .extended-content, #main-status-bar',
          placement: 'top',
        };
      }
    }
    return { selector: step.target, placement: step.placement ?? 'center' };
  }

  positionGuide() {
    if (!this.overlay) return;

    const { selector, placement } = this.currentTarget(
      this.steps[this.currentStep],
    );
    const panel = this.overlay.querySelector<HTMLElement>(
      '#tutorial-guide-panel',
    );
    const scrim = this.overlay.querySelector<HTMLElement>(
      '.tutorial-guide-scrim',
    );

    const spotlight = this.overlay.querySelector<HTMLElement>(
      '.tutorial-guide-spotlight',
    );

    if (!panel || !spotlight) return;

    const target = selector ? this.queryFirstVisible(selector) : null;

    if (!target || placement === 'center') {
      if (scrim) scrim.style.display = 'block';
      spotlight.hidden = true;
      panel.style.left = '50%';
      panel.style.top = '50%';
      panel.style.transform = 'translate(-50%, -50%)';
      return;
    }

    const rect = target.getBoundingClientRect();
    if (scrim) scrim.style.display = 'none';
    spotlight.hidden = false;
    this.placeSpotlight(spotlight, rect);

    panel.style.transform = 'none';

    const { left, top } = this.findPanelSpot(
      rect,
      panel.offsetWidth,
      panel.offsetHeight,
      placement,
    );
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }

  titlebarBottom() {
    return (
      document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0
    );
  }

  placeSpotlight(spotlight: HTMLElement, rect: DOMRect) {
    const padding = 6;
    const border = 2;
    const left = Math.max(rect.left - padding, border);
    const top = Math.max(rect.top - padding, this.titlebarBottom() + border);
    const right = Math.min(rect.right + padding, window.innerWidth - border);
    const bottom = Math.min(rect.bottom + padding, window.innerHeight - border);
    spotlight.style.left = `${left}px`;
    spotlight.style.top = `${top}px`;
    spotlight.style.width = `${right - left}px`;
    spotlight.style.height = `${bottom - top}px`;
  }

  findPanelSpot(
    rect: DOMRect,
    width: number,
    height: number,
    placement: Exclude<TutorialPlacement, 'center'>,
  ) {
    const gap = 12;
    const minTop = this.titlebarBottom() + gap;
    const spots = {
      right: { left: rect.right + gap, top: rect.top },
      left: { left: rect.left - width - gap, top: rect.top },
      top: { left: rect.left, top: rect.top - height - gap },
      bottom: { left: rect.left, top: rect.bottom + gap },
    };

    return [spots[placement], spots.top, spots.bottom, spots.right, spots.left]
      .map((spot) => {
        const left = Math.max(
          Math.min(spot.left, window.innerWidth - width - gap),
          gap,
        );
        const top = Math.max(
          Math.min(spot.top, window.innerHeight - height - gap),
          minTop,
        );
        const overlapX =
          Math.min(left + width, rect.right) - Math.max(left, rect.left);
        const overlapY =
          Math.min(top + height, rect.bottom) - Math.max(top, rect.top);
        return {
          left,
          top,
          overlap: Math.max(overlapX, 0) * Math.max(overlapY, 0),
        };
      })
      .reduce((best, spot) => (spot.overlap < best.overlap ? spot : best));
  }

  async nextStep() {
    if (this.currentStep < this.steps.length - 1) {
      do {
        this.currentStep++;
      } while (
        this.currentStep < this.steps.length - 1 &&
        this.shouldSkipStep(this.steps[this.currentStep])
      );
      void this.renderStep();
    } else {
      void this.complete();
    }
  }

  previousStep() {
    if (this.currentStep > 0) {
      do {
        this.currentStep--;
      } while (
        this.currentStep > 0 &&
        this.shouldSkipStep(this.steps[this.currentStep])
      );
      void this.renderStep();
    }
  }

  async complete() {
    if (window.electronAPI?.store) {
      await window.electronAPI.store.set('tutorialShown', true);
    }
    this.tutorialShown = true;
    this.close();
  }

  close() {
    // Dismissing the guide is intentional; closing the app leaves its checkpoint.
    void window.electronAPI?.store.delete('tutorial.guideProgress');
    if (this.overlay) {
      this.overlay.remove();
      this.overlay = null;
    }
    if (this.guideTimer !== null) {
      window.clearInterval(this.guideTimer);
      this.guideTimer = null;
    }
  }

  async reset() {
    if (window.electronAPI?.store) {
      await window.electronAPI.store.set('hasLaunchedBefore', false);
      await window.electronAPI.store.delete('tutorial.setupProgress');
      await window.electronAPI.store.delete('tutorial.guideProgress');
    }
  }

  async resetToTestFirstLaunch() {
    await this.reset();
  }

  forceShow() {
    this.show();
  }
}

if (typeof window !== 'undefined') {
  window.tutorialManager = new TutorialManager();

  window.tutorial = {
    show: () => window.tutorialManager.show(),
    showInApp: () => window.tutorialManager.showInApp(),
    reset: () => window.tutorialManager.reset(),
    resetFirstLaunch: () => window.tutorialManager.resetToTestFirstLaunch(),
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      window.tutorialManager.initialize();
    });
  } else {
    window.tutorialManager.initialize();
  }
}

export { type TutorialManager };
