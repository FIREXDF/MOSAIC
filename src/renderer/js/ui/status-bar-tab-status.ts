class StatusBarTabStatus {
  manager: Window['statusBarManager'];

  constructor(manager: Window['statusBarManager']) {
    this.manager = manager;
  }

  getPluralSuffix(count: number) {
    return count !== 1 ? 's' : '';
  }

  getToolsSnapshot(): StatusSnapshot {
    try {
      if (window.modManager?.mods) {
        const mods = window.modManager.mods;
        const enabledMods = mods.filter(
          (mod) => mod.status === 'active',
        ).length;

        return {
          content: this.manager.t('statusBar.modsEnabled', {
            enabled: enabledMods,
            total: mods.length,
            plural: this.getPluralSuffix(mods.length),
          }),
        };
      }
    } catch (error) {
      // Fall through to the play target below.
    }

    return this.getTargetSnapshot();
  }

  getPluginsSnapshot(): StatusSnapshot {
    try {
      if (window.pluginManager) {
        const plugins = window.pluginManager.plugins || [];
        const enabledPlugins = plugins.filter(
          (plugin) => plugin.enabled !== false,
        ).length;

        return {
          content: this.manager.t('statusBar.pluginsEnabled', {
            enabled: enabledPlugins,
            total: plugins.length,
            plural: this.getPluralSuffix(plugins.length),
          }),
        };
      }
    } catch (error) {
      // Fall through to the play target below.
    }

    return this.getTargetSnapshot();
  }

  getCharactersSnapshot(): StatusSnapshot {
    try {
      if (window.charactersManager?.characters) {
        const count = window.charactersManager.characters.size;
        return {
          content: this.manager.t('statusBar.charactersAvailable', {
            count,
            plural: this.getPluralSuffix(count),
          }),
        };
      }
    } catch (error) {
      // Fall through to the play target below.
    }

    return this.getTargetSnapshot();
  }

  getTargetSnapshot(): StatusSnapshot {
    const settings = window.settingsManager;
    const t = (key: string, params = {}) => ({
      content: this.manager.t(`statusBar.${key}`, params),
    });

    if (settings?.getAppRunMode() !== 'hardware') {
      const name = (settings?.getEmulatorPath() || '')
        .split(/[\\/]/)
        .pop()!
        .replace(/\.(exe|appimage|app)$/i, '');
      return name
        ? t('targetEmulator', { name })
        : t('targetEmulatorNotConfigured');
    }

    if (!settings.hasSwitchConfig()) return t('targetSwitchNotConfigured');

    switch (settings.getSwitchTransferMethod()) {
      case 'ftp':
        return t('targetSwitchFtp', { ip: settings.getSwitchIp() });
      case 'mtp':
        return t('targetSwitchMtp');
      default:
        return window.hardwareConnectionManager?.driveConnected
          ? t('targetSwitchConnected')
          : t('targetSwitchDisconnected');
    }
  }

  getDownloadsIdleSnapshot(): StatusSnapshot {
    const activeCount = Array.from(
      window.downloadManager?.activeDownloads?.values() || [],
    ).filter(
      (download) =>
        download.status === 'downloading' || download.status === 'extracting',
    ).length;

    if (activeCount > 0) {
      return {
        content: this.manager.t('statusBar.downloadsActive', {
          count: activeCount,
        }),
      };
    }

    const completedCount = window.downloadManager?.completedDownloads
      ? window.downloadManager.completedDownloads.length
      : 0;

    if (completedCount > 0) {
      return {
        content: this.manager.t('statusBar.downloadsCompleted', {
          count: completedCount,
          plural: this.getPluralSuffix(completedCount),
        }),
      };
    }

    return { content: this.manager.t('statusBar.downloadsNoActive') };
  }

  getSnapshotForTab(tab: StatusTab): StatusSnapshot {
    switch (tab) {
      case 'downloads':
        return this.getDownloadsIdleSnapshot();
      case 'tools':
        return this.getToolsSnapshot();
      case 'plugins':
        return this.getPluginsSnapshot();
      case 'characters':
        return this.getCharactersSnapshot();
      case 'settings':
      case 'fightplanner':
      case 'news':
      case 'marketplace':
      default:
        return this.getTargetSnapshot();
    }
  }
}
