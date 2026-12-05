import * as path from 'path';
import { app } from 'electron';

export const CONFLICT_WHITELIST_PATTERNS = [
  '\\.txt$',
  '\\.toml$',
  '\\.ini$',
  '\\.bin$',
  '\\.prcx$',
  'info.toml',
  'preview\\.(?:webp|jpe?g|png)$',
  'msg_name.xmsbt',
  'config.json',
  'msg_bgm.xmsbt',
  'ui_chara_db.prcx',
  'plugin.nro',
  'victory.toml',
  'README.txt',
  'READ ME.txt',
  '.DS_Store',
  '.xmsbt',
  'Readme.txt',
];

export const TEMP_FOLDERS = ['fightplanner-downloads', 'fightplanner-extract'];

export const PATHS = {
  logsDir: () => path.join(app.getPath('userData'), 'logs'),
  tempDir: () => app.getPath('temp'),
  localesDir: () => path.join(app.getAppPath(), 'assets', 'locales'),
  dataDir: () => path.join(app.getAppPath(), 'assets', 'data'),
  slotBackupsDir: () => path.join(app.getPath('userData'), 'slot-backups'),
  pluginBackupsDir: () => path.join(app.getPath('userData'), 'plugin-backups'),
  appIcon: () => path.join(app.getAppPath(), 'assets', 'app-icons', app.isPackaged ? (['alpha', 'beta'].find((name) => app.getVersion().includes(name)) ?? '') : 'dev', 'icon.png'),
};

export const ENV = {
  isDevelopment: process.env.NODE_ENV === 'development',
  isProduction: process.env.NODE_ENV === 'production' || !process.env.NODE_ENV,
};

export function validateConfig() {
  try {
    if (!app.isReady()) {
      throw new Error('App is not ready');
    }
    return true;
  } catch (error) {
    console.error('Configuration validation failed:', error);
    return false;
  }
}
