import { shell, IpcMain } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { spawn } from 'child_process';
import { getProtocolHandler } from '../../protocol/main-protocol-setup';
import {
  handleError,
  createErrorResponse,
  ErrorCodes,
} from '../../utils/error-handler';
import { PATHS, TEMP_FOLDERS } from '../../config';
import { HandlerResponse } from '../../types/common';
import { BaseHandlerArg, GenericHandler } from '../../types/common';
import store from '../../store/store';
import { openPathDetached } from '../../utils';
import type { ChildProcess } from 'child_process';

let emulatorProcess: ChildProcess | null = null;

const EMULATOR_START_TIMEOUT_MS = 1500;

const WEBLATE_STATS_URL =
  'https://weblate.shtrdchs.fr/api/components/mosaic/mosaic/statistics/?format=json&page_size=1000';
const WEBLATE_TIMEOUT_MS = 10000;

export type SystemHandlers = typeof SystemHandlers;

const resolveMacAppExecutable = (appPath: string): string | null => {
  const macOsDir = path.join(appPath, 'Contents', 'MacOS');

  if (!fs.existsSync(macOsDir)) {
    return null;
  }

  const executable = fs
    .readdirSync(macOsDir)
    .map((fileName) => path.join(macOsDir, fileName))
    .find((filePath) => {
      const stats = fs.statSync(filePath);
      return stats.isFile() && (stats.mode & 0o111) !== 0;
    });

  return executable || null;
};

const ensureExecutableOnLinux = (filePath: string) => {
  if (process.platform !== 'linux') {
    return;
  }

  const stats = fs.statSync(filePath);
  if (stats.isFile() && (stats.mode & 0o111) === 0) {
    fs.chmodSync(filePath, stats.mode | 0o755);
  }
};

const getEmulatorArgs = (
  emulatorType: string,
  gamePath: string,
  fullscreen: boolean,
) => {
  switch (emulatorType.toLowerCase()) {
    case 'yuzu':
      return fullscreen ? ['-f', '-g', gamePath] : ['-g', gamePath];
    case 'ryujinx':
      return [gamePath];
    default:
      return [gamePath];
  }
};

const waitForProcessStart = (
  childProcess: ChildProcess,
): Promise<{ success: true } | { success: false; error: string }> => {
  return new Promise((resolve) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      childProcess.off('error', onError);
      childProcess.off('exit', onExit);
    };

    const settle = (
      result: { success: true } | { success: false; error: string },
    ) => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      resolve(result);
    };

    const timer = setTimeout(
      () => settle({ success: true }),
      EMULATOR_START_TIMEOUT_MS,
    );

    const onError = (error: Error) => {
      settle({ success: false, error: error.message });
    };

    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      if (code === 0) {
        settle({ success: true });
        return;
      }

      const exitReason =
        code !== null
          ? `exited immediately with code ${code}`
          : `exited immediately with signal ${signal}`;
      settle({ success: false, error: `Emulator ${exitReason}` });
    };

    childProcess.once('error', onError);
    childProcess.once('exit', onExit);
  });
};

const SystemHandlers = {
  ['open-url']: async (common: BaseHandlerArg, url: string) => {
    try {
      if (!['http:', 'https:'].includes(new URL(url).protocol)) {
        return createErrorResponse(
          ErrorCodes.INVALID_PATH,
          'Only web links can be opened',
        );
      }
      await shell.openExternal(url);
      return { success: true };
    } catch (error) {
      handleError(error, 'open-url');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['open-fightplanner-link']: async (common: BaseHandlerArg, url: string) => {
    try {
      if (!url || !/^(?:fightplanner|mosaic):/i.test(url)) {
        return createErrorResponse(
          ErrorCodes.INVALID_PROTOCOL_LINK,
          'Invalid protocol link',
        );
      }
      const handler = getProtocolHandler();
      if (handler) {
        handler.handleDeepLink(url);
        return { success: true };
      } else {
        return createErrorResponse(
          ErrorCodes.PROTOCOL_HANDLER_NOT_INITIALIZED,
          'Protocol handler not initialized',
        );
      }
    } catch (error) {
      handleError(error, 'open-fightplanner-link');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['cancel-download']: async (common: BaseHandlerArg, downloadId: string) => {
    try {
      const handler = getProtocolHandler();
      if (handler) {
        return handler.cancelDownload(downloadId);
      } else {
        return createErrorResponse(
          ErrorCodes.PROTOCOL_HANDLER_NOT_INITIALIZED,
          'Protocol handler not initialized',
        );
      }
    } catch (error) {
      handleError(error, 'cancel-download');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['pause-download']: async (common: BaseHandlerArg, downloadId: string) => {
    try {
      const handler = getProtocolHandler();
      if (handler) {
        return handler.pauseDownload(downloadId);
      } else {
        return createErrorResponse(
          ErrorCodes.PROTOCOL_HANDLER_NOT_INITIALIZED,
          'Protocol handler not initialized',
        );
      }
    } catch (error) {
      handleError(error, 'pause-download');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['resume-download']: async (common: BaseHandlerArg, downloadId: string) => {
    try {
      const handler = getProtocolHandler();
      if (handler) {
        return handler.resumeDownload(downloadId);
      } else {
        return createErrorResponse(
          ErrorCodes.PROTOCOL_HANDLER_NOT_INITIALIZED,
          'Protocol handler not initialized',
        );
      }
    } catch (error) {
      handleError(error, 'resume-download');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['open-config-file']: async (common: BaseHandlerArg) => {
    try {
      if (store && store.path) {
        await openPathDetached(store.path);
        return { success: true };
      }
      return createErrorResponse(
        ErrorCodes.FILE_NOT_FOUND,
        'Configuration file path not found',
      );
    } catch (error) {
      handleError(error, 'open-config-file');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['get-logs-path']: async (common: BaseHandlerArg) => {
    return PATHS.logsDir();
  },

  ['list-log-files']: async (
    common: BaseHandlerArg,
  ): HandlerResponse<{
    files: Array<{
      name: string;
      filePath: string;
      size: number;
      modifiedAt: string;
    }>;
  }> => {
    try {
      const logsDir = PATHS.logsDir();
      if (!fs.existsSync(logsDir)) {
        return { success: true, files: [] };
      }

      const files = fs
        .readdirSync(logsDir)
        .filter((fileName) => /\.(log|txt|json)$/i.test(fileName))
        .map((fileName) => {
          const filePath = path.join(logsDir, fileName);
          const stats = fs.statSync(filePath);
          return {
            name: fileName,
            filePath,
            size: stats.size,
            modifiedAt: stats.mtime.toISOString(),
          };
        })
        .filter((entry) => fs.statSync(entry.filePath).isFile())
        .sort(
          (left, right) =>
            new Date(right.modifiedAt).getTime() -
            new Date(left.modifiedAt).getTime(),
        );

      return { success: true, files };
    } catch (error) {
      handleError(error, 'list-log-files');
      return createErrorResponse(ErrorCodes.FILE_READ_ERROR, error.message);
    }
  },

  ['read-log-file']: async (common: BaseHandlerArg, filePath: string) => {
    try {
      const logsDir = path.resolve(PATHS.logsDir());
      const resolvedFilePath = path.resolve(filePath);
      if (
        path.relative(logsDir, resolvedFilePath).startsWith('..') ||
        path.isAbsolute(path.relative(logsDir, resolvedFilePath))
      ) {
        throw new Error('Invalid log file path');
      }
      const content = fs.readFileSync(resolvedFilePath, 'utf8');
      return { success: true, content };
    } catch (error) {
      handleError(error, 'read-log-file');
      return createErrorResponse(ErrorCodes.FILE_READ_ERROR, error.message);
    }
  },

  ['clear-temp-files']: async (
    common: BaseHandlerArg,
  ): HandlerResponse<{
    deletedFiles: number;
    deletedFolders: number;
    totalSize: string;
  }> => {
    try {
      const roots = TEMP_FOLDERS.map((name) =>
        path.join(PATHS.tempDir(), name),
      ).filter((folderPath) => fs.existsSync(folderPath));

      const files: string[] = [];
      let deletedFolders = 0;
      let totalSize = 0;

      const inParallel = async (
        items: string[],
        run: (item: string) => Promise<void>,
      ) => {
        let next = 0;
        await Promise.all(
          Array.from({ length: 32 }, async () => {
            while (next < items.length) await run(items[next++]);
          }),
        );
      };

      const pendingDirs = [...roots];
      while (pendingDirs.length) {
        const dirPath = pendingDirs.pop()!;
        try {
          for (const entry of await fs.promises.readdir(dirPath, {
            withFileTypes: true,
          })) {
            const entryPath = path.join(dirPath, entry.name);
            if (entry.isDirectory()) {
              deletedFolders++;
              pendingDirs.push(entryPath);
            } else {
              files.push(entryPath);
            }
          }
        } catch (err) {
          console.warn('Error calculating size:', err);
        }
      }

      await inParallel(files, async (file) => {
        totalSize += await fs.promises
          .lstat(file)
          .then((stats) => stats.size)
          .catch(() => 0);
      });

      const sender = common.event.sender;
      const total = files.length + roots.length;
      let done = 0;
      let lastSent = 0;
      const step = () => {
        done++;
        const now = Date.now();
        if ((now - lastSent < 50 && done < total) || sender.isDestroyed()) {
          return;
        }
        lastSent = now;
        sender.send('clear-temp-files-progress', { done, total });
      };

      await inParallel(files, async (file) => {
        await fs.promises
          .rm(file, { force: true })
          .catch((err) =>
            console.warn(`Failed to delete ${file}:`, err.message),
          );
        step();
      });

      for (const folderPath of roots) {
        try {
          await fs.promises.rm(folderPath, { recursive: true, force: true });
          console.log(`Cleaned temporary folder: ${folderPath}`);
        } catch (err) {
          console.warn(`Failed to delete ${folderPath}:`, err.message);
        }
        step();
      }

      const sizeMB = (totalSize / (1024 * 1024)).toFixed(2);

      return {
        success: true,
        deletedFiles: files.length,
        deletedFolders,
        totalSize: sizeMB,
      };
    } catch (error) {
      handleError(error, 'clear-temp-files');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['launch-emulator']: async (
    common: BaseHandlerArg,
    emulatorType: string,
    emulatorPath: string,
    gamePath: string,
    fullscreen: boolean,
    force: boolean = false,
  ): HandlerResponse => {
    try {
      if (!force && emulatorProcess && emulatorProcess.pid) {
        try {
          process.kill(emulatorProcess.pid, 0);
          return createErrorResponse(
            ErrorCodes.EMULATOR_ALREADY_RUNNING,
            'emulator_already_running',
          );
        } catch {
          emulatorProcess = null;
        }
      }

      if (!fs.existsSync(emulatorPath)) {
        return createErrorResponse(
          ErrorCodes.FILE_NOT_FOUND,
          'Emulator not found at specified path',
        );
      }

      if (!fs.existsSync(gamePath)) {
        return createErrorResponse(
          ErrorCodes.FILE_NOT_FOUND,
          'Game file not found at specified path',
        );
      }

      const launchPath =
        process.platform === 'darwin' &&
        emulatorPath.toLowerCase().endsWith('.app')
          ? resolveMacAppExecutable(emulatorPath)
          : emulatorPath;

      if (!launchPath) {
        return createErrorResponse(
          ErrorCodes.FILE_NOT_FOUND,
          'Could not find an executable inside the selected macOS app bundle',
        );
      }

      ensureExecutableOnLinux(launchPath);

      console.log('[launch-emulator] Launching emulator:', emulatorType);
      console.log('[launch-emulator] Emulator path:', launchPath);

      const args = getEmulatorArgs(emulatorType, gamePath, fullscreen);

      const childProcess = spawn(launchPath, args, {
        cwd: path.dirname(launchPath),
        detached: true,
        stdio: 'ignore',
      });
      emulatorProcess = childProcess;

      childProcess.on('exit', () => {
        emulatorProcess = null;
      });

      childProcess.on('error', () => {
        emulatorProcess = null;
      });

      const startResult = await waitForProcessStart(childProcess);

      if (!startResult.success) {
        emulatorProcess = null;
        return createErrorResponse(
          ErrorCodes.EMULATOR_LAUNCH_ERROR,
          startResult.error,
        );
      }

      childProcess.unref();
      console.log(
        '[launch-emulator] Emulator launched successfully with args:',
        args,
      );
      return { success: true };
    } catch (error) {
      handleError(error, 'launch-emulator');
      return createErrorResponse(
        ErrorCodes.EMULATOR_LAUNCH_ERROR,
        error.message,
      );
    }
  },

  ['load-locale']: async (
    common: BaseHandlerArg,
    locale: string,
  ): HandlerResponse<{
    translations: Record<string, string>;
  }> => {
    try {
      const localesPath = PATHS.localesDir();
      const localePath = path.join(localesPath, `${locale}.json`);

      if (!fs.existsSync(localePath)) {
        console.warn(
          `Locale file not found: ${localePath}, falling back to English`,
        );
        const enPath = path.join(localesPath, 'en.json');
        if (fs.existsSync(enPath)) {
          const content = fs.readFileSync(enPath, 'utf8');
          return { success: true, translations: JSON.parse(content) };
        }
        return createErrorResponse(
          ErrorCodes.LOCALE_LOAD_ERROR,
          'Locale file not found',
        );
      }

      const content = fs.readFileSync(localePath, 'utf8');
      const translations = JSON.parse(content);
      return { success: true, translations };
    } catch (error) {
      handleError(error, 'load-locale');
      return createErrorResponse(ErrorCodes.LOCALE_LOAD_ERROR, error.message);
    }
  },

  ['list-locales']: async (common: BaseHandlerArg) => {
    try {
      const locales = fs
        .readdirSync(PATHS.localesDir())
        .filter((file) => file.endsWith('.json'))
        .map((file) => file.slice(0, -'.json'.length))
        .sort();
      return { success: true, locales };
    } catch (error) {
      handleError(error, 'list-locales');
      return createErrorResponse(ErrorCodes.LOCALE_LOAD_ERROR, error.message);
    }
  },

  ['get-locale-progress']: async (
    common: BaseHandlerArg,
  ): HandlerResponse<{ progress: Record<string, number> }> => {
    try {
      const response = await fetch(WEBLATE_STATS_URL, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(WEBLATE_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`Weblate returned HTTP ${response.status}`);
      }
      const { results } = (await response.json()) as {
        results: { code: string; translated_percent: number }[];
      };
      return {
        success: true,
        progress: Object.fromEntries(
          results.map(({ code, translated_percent }) => [
            code,
            Math.floor(translated_percent),
          ]),
        ),
      };
    } catch (error) {
      console.warn('Could not load translation progress:', error.message);
      return createErrorResponse(ErrorCodes.LOCALE_LOAD_ERROR, error.message);
    }
  },

  ['get-available-drives']: async (common: BaseHandlerArg) => {
    try {
      const { detectDrives } = require('../../utils/drive-detector');
      const drives = await detectDrives();
      return { success: true, drives };
    } catch (error) {
      handleError(error, 'get-available-drives');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['check-path-accessible']: async (
    common: BaseHandlerArg,
    targetPath: string,
  ) => {
    try {
      if (!targetPath || typeof targetPath !== 'string') {
        return { success: true, accessible: false };
      }

      const { resolveDrivePath } = require('../../utils/drive-detector');
      const resolvedPath = await resolveDrivePath(targetPath);

      if (!resolvedPath || !fs.existsSync(resolvedPath)) {
        return { success: true, accessible: false };
      }

      fs.accessSync(resolvedPath, fs.constants.R_OK);
      return { success: true, accessible: true, resolvedPath };
    } catch (error) {
      return { success: true, accessible: false };
    }
  },
} as const;

export function registerSystemHandlers(ipcMain: IpcMain) {
  for (const channel of Object.keys(SystemHandlers)) {
    const handler = SystemHandlers[channel] as GenericHandler;

    ipcMain.handle(channel, (event, ...rest: unknown[]) => {
      return handler({ event }, ...rest);
    });
  }
}
