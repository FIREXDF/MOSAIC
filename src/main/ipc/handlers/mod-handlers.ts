import { dialog, IpcMain, BrowserWindow } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

import ModUtils, { Mod, ModSlotCount, SlotCountIssue } from '../../mod-utils';
import { captureModsDebugSnapshot } from '../../debug-library-snapshot';
import store from '../../store/store';
import {
  handleError,
  createErrorResponse,
  ErrorCodes,
} from '../../utils/error-handler';
import { resolveVirtualPath } from '../../utils/virtual-paths';
import FppHandler from '../../transfer/fpp-handler';
import { HandlerResponse } from '../../types/common';
import { BaseHandlerArg, GenericHandler } from '../../types/common';
import {
  ModScanner,
  PathData,
  ScanModResult,
} from '../../mod-utils/mod-scanner';
import { ConfigMode, SlotChanger } from '../../mod-utils/slot-changer';
import { SoundAssigner } from '../../mod-utils/sound-assigner';
import {
  ArchiveChoice,
  resolveArchiveChoice,
  resolveModWarning,
} from '../../mod-utils/mod-warnings';
import { PATHS } from '../../config';
import { moveToTrash } from '../../utils/trash';
import PluginUpdateChecker, {
  ModUpdateResult,
  ModUpdateWatch,
} from '../../plugins/plugin-update-checker';

const MOD_LOCK_ERROR_CODES = new Set(['EPERM', 'EACCES', 'EBUSY']);
const MOD_RENAME_RETRY_DELAYS_MS = [0, 50, 100, 250];

const isModInUseError = (error: unknown) =>
  MOD_LOCK_ERROR_CODES.has(
    String((error as NodeJS.ErrnoException | undefined)?.code || ''),
  );

const waitForModLock = (delayMs: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, delayMs);
  });

const renameModFolderWithRetry = async (from: string, to: string) => {
  let lastLockError: unknown;

  for (const delayMs of MOD_RENAME_RETRY_DELAYS_MS) {
    if (delayMs > 0) {
      await waitForModLock(delayMs);
    }

    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (!isModInUseError(error)) {
        throw error;
      }
      lastLockError = error;
    }
  }

  throw lastLockError;
};

export type ModHandlers = typeof ModHandlers;

const ModHandlers = {
  ['read-mod-directory']: async (
    common: BaseHandlerArg,
    modPath: string,
    relativePath = '',
  ): HandlerResponse<{
    entries: Array<{
      name: string;
      relativePath: string;
      type: 'directory' | 'file';
      size: number;
    }>;
  }> => {
    try {
      const modRoot = fs.realpathSync(
        path.resolve(resolveVirtualPath(modPath)),
      );
      const requestedPath = path.resolve(modRoot, relativePath);
      const relativeTarget = path.relative(modRoot, requestedPath);

      if (
        relativeTarget === '..' ||
        relativeTarget.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relativeTarget) ||
        !fs.existsSync(requestedPath) ||
        !fs.statSync(requestedPath).isDirectory()
      ) {
        return createErrorResponse(
          ErrorCodes.MOD_READ_ERROR,
          'Invalid folder path',
        );
      }

      const realRequestedPath = fs.realpathSync(requestedPath);
      const realRelativeTarget = path.relative(modRoot, realRequestedPath);
      if (
        realRelativeTarget === '..' ||
        realRelativeTarget.startsWith(`..${path.sep}`) ||
        path.isAbsolute(realRelativeTarget)
      ) {
        return createErrorResponse(
          ErrorCodes.MOD_READ_ERROR,
          'Folder path is outside the mod',
        );
      }

      const dirEntries = await fs.promises.readdir(realRequestedPath, {
        withFileTypes: true,
      });
      const entries = await Promise.all(
        dirEntries
          .filter((entry) => !entry.isSymbolicLink())
          .map(async (entry) => {
            const entryRelativePath = path.join(relativeTarget, entry.name);
            const entryPath = path.join(realRequestedPath, entry.name);
            const isDirectory = entry.isDirectory();
            let size = 0;

            if (!isDirectory) {
              try {
                size = (await fs.promises.stat(entryPath)).size;
              } catch {
                // The entry can disappear while the folder is being read.
              }
            }

            return {
              name: entry.name,
              relativePath: entryRelativePath,
              type: isDirectory ? ('directory' as const) : ('file' as const),
              size,
            };
          }),
      );

      entries.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      });

      return { success: true, entries };
    } catch (error) {
      handleError(error, 'read-mod-directory');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['read-mod-file-preview']: async (
    common: BaseHandlerArg,
    modPath: string,
    relativePath: string,
  ): HandlerResponse<{
    content: string | null;
    size: number;
    previewable: boolean;
    truncated: boolean;
  }> => {
    try {
      const modRoot = fs.realpathSync(
        path.resolve(resolveVirtualPath(modPath)),
      );
      const requestedPath = path.resolve(modRoot, relativePath);
      const relativeTarget = path.relative(modRoot, requestedPath);

      if (
        !relativePath ||
        relativeTarget === '..' ||
        relativeTarget.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relativeTarget) ||
        !fs.existsSync(requestedPath) ||
        !fs.statSync(requestedPath).isFile()
      ) {
        return createErrorResponse(
          ErrorCodes.MOD_READ_ERROR,
          'Invalid file path',
        );
      }

      const realRequestedPath = fs.realpathSync(requestedPath);
      const realRelativeTarget = path.relative(modRoot, realRequestedPath);
      if (
        realRelativeTarget === '..' ||
        realRelativeTarget.startsWith(`..${path.sep}`) ||
        path.isAbsolute(realRelativeTarget)
      ) {
        return createErrorResponse(
          ErrorCodes.MOD_READ_ERROR,
          'File path is outside the mod',
        );
      }

      const stat = await fs.promises.stat(realRequestedPath);
      const previewableExtensions = new Set([
        '.txt',
        '.md',
        '.json',
        '.toml',
        '.ini',
        '.cfg',
        '.xml',
        '.prcxml',
        '.csv',
        '.yaml',
        '.yml',
        '.lua',
        '.nut',
        '.py',
        '.js',
        '.ts',
        '.css',
        '.html',
        '.rs',
        '.c',
        '.h',
        '.cpp',
        '.hpp',
        '.sh',
        '.log',
      ]);
      const extension = path.extname(realRequestedPath).toLowerCase();
      const previewable = previewableExtensions.has(extension);

      if (!previewable) {
        return {
          success: true,
          content: null,
          size: stat.size,
          previewable: false,
          truncated: false,
        };
      }

      const maxPreviewBytes = 256 * 1024;
      const length = Math.min(stat.size, maxPreviewBytes);
      const handle = await fs.promises.open(realRequestedPath, 'r');
      const buffer = Buffer.alloc(length);

      try {
        await handle.read(buffer, 0, length, 0);
      } finally {
        await handle.close();
      }

      return {
        success: true,
        content: buffer.toString('utf8'),
        size: stat.size,
        previewable: true,
        truncated: stat.size > maxPreviewBytes,
      };
    } catch (error) {
      handleError(error, 'read-mod-file-preview');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['read-mods-folder']: async (
    common: BaseHandlerArg,
    modsPath: string,
  ): HandlerResponse<{
    activeMods: Mod[];
    disabledMods: Mod[];
  }> => {
    try {
      const result = ModUtils.readAllMods(modsPath);
      captureModsDebugSnapshot(modsPath, result);

      return {
        success: true,
        ...result,
      };
    } catch (error) {
      handleError(error, 'read-mods-folder');
      return {
        success: false,
        error: error.message,
      };
    }
  },

  ['apply-mod-batch-state']: async (
    common: BaseHandlerArg,
    modsPath: string,
    enabledModNames: string[],
  ): HandlerResponse<{
    activeMods: Mod[];
    disabledMods: Mod[];
  }> => {
    try {
      const result = ModUtils.applyModBatchState(modsPath, enabledModNames);
      return {
        success: true,
        ...result,
      };
    } catch (error) {
      handleError(error, 'apply-mod-batch-state');
      return createErrorResponse(ErrorCodes.MOD_RENAME_ERROR, error.message);
    }
  },

  ['ensure-mods-folder-available']: async (
    common: BaseHandlerArg,
    modsPath: string,
  ): HandlerResponse => {
    try {
      const resolvedModsPath = modsPath ? resolveVirtualPath(modsPath) : '';
      if (
        !resolvedModsPath ||
        !fs.existsSync(resolvedModsPath) ||
        !fs.statSync(resolvedModsPath).isDirectory()
      ) {
        console.error('[ModHandlers] Mods folder unavailable:', {
          requestedPath: modsPath,
          resolvedPath: resolvedModsPath,
        });
        return createErrorResponse(
          ErrorCodes.FOLDER_NOT_FOUND,
          `Mods folder is not available. Reconnect your Switch and make sure this folder exists: ${modsPath}`,
        );
      }

      return { success: true };
    } catch (error) {
      handleError(error, 'ensure-mods-folder-available');
      return createErrorResponse(ErrorCodes.FOLDER_NOT_FOUND, error.message);
    }
  },

  ['get-preview-image']: async (common: BaseHandlerArg, modPath: string) => {
    try {
      const previewPath = ModUtils.getPreviewImagePath(modPath);
      if (previewPath) {
        const mtime = fs.statSync(previewPath).mtimeMs;
        return `${ModUtils.pathToFileUrl(previewPath)}?t=${Math.round(mtime)}`;
      }
      return null;
    } catch (error) {
      handleError(error, 'get-preview-image');
      return null;
    }
  },

  ['get-mod-info']: async (common: BaseHandlerArg, modPath: string) => {
    try {
      return ModUtils.readModInfo(modPath);
    } catch (error) {
      handleError(error, 'get-mod-info');
      return null;
    }
  },

  ['save-mod-info']: async (
    common: BaseHandlerArg,
    modPath: string,
    infoData,
  ): HandlerResponse => {
    try {
      const infoPath = path.join(modPath, 'info.toml');
      let tomlContent = '';

      if (infoData.display_name)
        tomlContent += `display_name = "${infoData.display_name}"\n`;
      if (infoData.authors) tomlContent += `authors = "${infoData.authors}"\n`;
      if (infoData.version) tomlContent += `version = "${infoData.version}"\n`;
      if (infoData.category)
        tomlContent += `category = "${infoData.category}"\n`;
      if (infoData.url) tomlContent += `url = "${infoData.url}"\n`;
      if (infoData.description)
        tomlContent += `description = """\n${infoData.description}\n"""\n`;

      fs.writeFileSync(infoPath, tomlContent, 'utf8');
      return { success: true };
    } catch (error) {
      handleError(error, 'save-mod-info');
      return createErrorResponse(ErrorCodes.MOD_SAVE_ERROR, error.message);
    }
  },

  ['read-mod-info-raw']: async (common: BaseHandlerArg, modPath: string) => {
    try {
      const infoPath = path.join(modPath, 'info.toml');
      if (!fs.existsSync(infoPath)) return '';
      const content = fs.readFileSync(infoPath, 'utf8');
      return content;
    } catch (error) {
      handleError(error, 'read-mod-info-raw');
      return '';
    }
  },

  ['save-mod-info-raw']: async (
    common: BaseHandlerArg,
    modPath,
    tomlContent,
  ): HandlerResponse => {
    try {
      const infoPath = path.join(modPath, 'info.toml');
      fs.writeFileSync(infoPath, tomlContent, 'utf8');
      return { success: true };
    } catch (error) {
      handleError(error, 'save-mod-info-raw');
      return createErrorResponse(ErrorCodes.MOD_SAVE_ERROR, error.message);
    }
  },

  ['save-mod-preview']: async (
    common: BaseHandlerArg,
    modPath: string,
    previewData: ArrayBuffer | Uint8Array,
  ): HandlerResponse<{ previewPath: string }> => {
    try {
      if (
        !modPath ||
        !fs.existsSync(modPath) ||
        !fs.statSync(modPath).isDirectory()
      ) {
        return createErrorResponse(
          ErrorCodes.MOD_NOT_FOUND,
          'Mod folder does not exist',
        );
      }

      const previewPath = path.join(modPath, 'preview.webp');
      const buffer = Buffer.from(
        previewData instanceof Uint8Array
          ? previewData
          : new Uint8Array(previewData),
      );

      fs.writeFileSync(previewPath, buffer);

      return {
        success: true,
        previewPath: ModUtils.pathToFileUrl(previewPath) || previewPath,
      };
    } catch (error) {
      handleError(error, 'save-mod-preview');
      return createErrorResponse(ErrorCodes.MOD_SAVE_ERROR, error.message);
    }
  },

  ['createFpp']: async (
    _common: BaseHandlerArg,
    name: string,
    fppVersion: string,
    thumbnailPath: string | null,
    modPaths: string[],
  ): HandlerResponse<{ filePath?: string }> => {
    try {
      if (
        !name ||
        !modPaths ||
        !Array.isArray(modPaths) ||
        modPaths.length === 0
      ) {
        return createErrorResponse(
          ErrorCodes.UNKNOWN_ERROR,
          'Name and modPaths array are required',
        );
      }

      const mainWindow = BrowserWindow.fromWebContents(_common.event.sender);
      if (!mainWindow) {
        return createErrorResponse(
          ErrorCodes.UNKNOWN_ERROR,
          'No main window found',
        );
      }

      const safeName = name.replace(/[^a-z0-9]/gi, '_').toLowerCase();

      const saveResult = await dialog.showSaveDialog(mainWindow, {
        title: 'Save FPP File',
        defaultPath: `${safeName}.fpp`,
        filters: [{ name: 'MOSAIC Pack', extensions: ['fpp'] }],
      });

      if (saveResult.canceled || !saveResult.filePath) {
        return { success: false, canceled: true };
      }

      console.log(
        `Creating FPP pack: ${name} (v${fppVersion}) with ${modPaths.length} mods`,
      );

      const outputPath = saveResult.filePath;
      const result = await FppHandler.createFpp(
        name,
        fppVersion,
        thumbnailPath,
        modPaths,
        outputPath,
        mainWindow,
      );

      return {
        success: result.success,
        filePath: result.filePath,
      };
    } catch (error) {
      handleError(error, 'create-fpp');
      return createErrorResponse(ErrorCodes.UNKNOWN_ERROR, error.message);
    }
  },

  ['rename-mod']: async (
    common: BaseHandlerArg,
    modPath: string,
    newName: string,
  ): HandlerResponse<{
    newPath: string;
  }> => {
    try {
      const parentDir = path.dirname(modPath);
      const newPath = path.join(parentDir, newName);
      if (fs.existsSync(newPath)) {
        return createErrorResponse(
          ErrorCodes.MOD_RENAME_ERROR,
          'A mod with this name already exists',
        );
      }
      await renameModFolderWithRetry(modPath, newPath);
      await SlotChanger.renameBackup(modPath, newPath).catch((error) =>
        console.warn('[rename-mod] Failed to rename slot backup:', error),
      );
      return { success: true, newPath };
    } catch (error) {
      handleError(error, 'rename-mod');
      if (isModInUseError(error)) {
        return createErrorResponse(
          ErrorCodes.MOD_IN_USE,
          'This mod folder is currently in use by another program. Close the game, the emulator or any window browsing this folder and try again',
        );
      }
      return createErrorResponse(ErrorCodes.MOD_RENAME_ERROR, error.message);
    }
  },

  ['delete-mod']: async (
    common: BaseHandlerArg,
    modPath: string,
    options: { permanent?: boolean } = {},
  ): HandlerResponse<{ permanent: boolean }> => {
    try {
      if (!fs.existsSync(modPath)) {
        return createErrorResponse(
          ErrorCodes.MOD_NOT_FOUND,
          'Mod folder does not exist',
        );
      }
      const configuredModsPath = store.get('modsPath') as string | null;
      if (!configuredModsPath) {
        return createErrorResponse(
          ErrorCodes.FOLDER_NOT_FOUND,
          'Mods folder not configured. Please set it in Settings.',
        );
      }

      const modsRoot = path.resolve(resolveVirtualPath(configuredModsPath));
      const allowedRoots = [
        modsRoot,
        path.join(path.dirname(modsRoot), '{disabled_mod}'),
      ];
      const target = path.resolve(modPath);
      const isInsideModsFolder = allowedRoots.some((root) => {
        const relative = path.relative(root, target);
        return (
          !!relative && !relative.startsWith('..') && !path.isAbsolute(relative)
        );
      });

      if (!isInsideModsFolder) {
        return createErrorResponse(
          ErrorCodes.MOD_DELETE_ERROR,
          'Mod path is outside the mods folder',
        );
      }

      const ownsBackup = await SlotChanger.hasBackup(target);
      const result = await moveToTrash(target, options.permanent);
      if (result.success && ownsBackup) await SlotChanger.deleteBackup(target);
      return result;
    } catch (error) {
      handleError(error, 'delete-mod');
      return createErrorResponse(ErrorCodes.MOD_DELETE_ERROR, error.message);
    }
  },

  ['delete-slot-backups']: async (): HandlerResponse<{ count: number }> => {
    try {
      const backupsDir = PATHS.slotBackupsDir();
      const count = fs.existsSync(backupsDir)
        ? fs.readdirSync(backupsDir).length
        : 0;
      fs.rmSync(backupsDir, { recursive: true, force: true });
      return { success: true, count };
    } catch (error) {
      handleError(error, 'delete-slot-backups');
      return createErrorResponse(ErrorCodes.MOD_DELETE_ERROR, error.message);
    }
  },

  ['respond-mod-warning']: async (
    common: BaseHandlerArg,
    requestId: string,
    accepted: boolean,
  ): HandlerResponse => {
    resolveModWarning(requestId, accepted === true);
    return { success: true };
  },

  ['respond-mod-archive-choice']: async (
    common: BaseHandlerArg,
    requestId: string,
    choice: ArchiveChoice,
  ): HandlerResponse => {
    resolveArchiveChoice(requestId, Array.isArray(choice) ? choice : null);
    return { success: true };
  },

  ['delete-conflict-file']: async (
    common: BaseHandlerArg,
    modPath: string,
    conflictFilePath: string,
    options: { permanent?: boolean } = {},
  ): HandlerResponse<{ permanent: boolean }> => {
    try {
      if (
        !modPath ||
        !fs.existsSync(modPath) ||
        !fs.statSync(modPath).isDirectory()
      ) {
        return createErrorResponse(
          ErrorCodes.MOD_NOT_FOUND,
          'Mod folder does not exist',
        );
      }

      if (!conflictFilePath || path.isAbsolute(conflictFilePath)) {
        return createErrorResponse(
          ErrorCodes.MOD_DELETE_ERROR,
          'Invalid conflict file path',
        );
      }

      const modRoot = path.resolve(modPath);
      const targetPath = path.resolve(modRoot, conflictFilePath);
      const relativeTarget = path.relative(modRoot, targetPath);

      if (relativeTarget.startsWith('..') || path.isAbsolute(relativeTarget)) {
        return createErrorResponse(
          ErrorCodes.MOD_DELETE_ERROR,
          'Conflict file path is outside the mod folder',
        );
      }

      if (!fs.existsSync(targetPath)) {
        return createErrorResponse(
          ErrorCodes.MOD_NOT_FOUND,
          'Conflict file does not exist',
        );
      }

      return await moveToTrash(targetPath, options.permanent);
    } catch (error) {
      handleError(error, 'delete-conflict-file');
      return createErrorResponse(ErrorCodes.MOD_DELETE_ERROR, error.message);
    }
  },

  ['toggle-mod']: async (
    common: BaseHandlerArg,
    modPath: string,
    modsBasePath: string,
  ): HandlerResponse<{
    newPath: string;
    isNowActive: boolean;
  }> => {
    try {
      const resolvedModsBasePath = resolveVirtualPath(modsBasePath);
      const modName = path.basename(modPath);
      const parentDir = path.dirname(resolvedModsBasePath);
      const disabledModsPath = path.join(parentDir, '{disabled_mod}');
      const isInActiveMods =
        modPath.includes(resolvedModsBasePath) &&
        !modPath.includes('{disabled_mods}');

      let targetPath;
      if (isInActiveMods) {
        if (!fs.existsSync(disabledModsPath)) {
          fs.mkdirSync(disabledModsPath, { recursive: true });
        }
        targetPath = path.join(disabledModsPath, modName);
      } else {
        targetPath = path.join(resolvedModsBasePath, modName);
      }

      if (fs.existsSync(targetPath)) {
        return createErrorResponse(
          ErrorCodes.MOD_RENAME_ERROR,
          'A mod with this name already exists in the target location',
        );
      }

      await renameModFolderWithRetry(modPath, targetPath);

      return {
        success: true,
        newPath: targetPath,
        isNowActive: !isInActiveMods,
      };
    } catch (error) {
      handleError(error, 'toggle-mod');
      if (isModInUseError(error)) {
        return createErrorResponse(
          ErrorCodes.MOD_IN_USE,
          'This mod folder is currently in use by another program. Close the game, the emulator or any window browsing this folder and try again',
        );
      }
      return createErrorResponse(ErrorCodes.MOD_RENAME_ERROR, error.message);
    }
  },

  ['scan-mod']: async (
    common: BaseHandlerArg,
    modPath: string,
  ): HandlerResponse<{
    data: ScanModResult;
  }> => {
    try {
      const data = await ModScanner.scanModFiles(modPath);
      return { success: true, data };
    } catch (error) {
      handleError(error, 'scan-mod-slots');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['change-slots']: async (
    common: BaseHandlerArg,
    modPath: string,
    pathData: PathData,
    slotAssignments: Map<string, Map<string, string>>,
    deletedSlots: Map<string, Set<string>>,
    options: { backup?: boolean; configMode?: ConfigMode } = {},
  ): HandlerResponse => {
    try {
      if (options.backup) {
        await SlotChanger.backupMod(modPath);
      }

      await SlotChanger.applySlotChanges(
        modPath,
        pathData,
        slotAssignments,
        deletedSlots,
        options.configMode,
      );

      return { success: true };
    } catch (error) {
      handleError(error, 'change-slots');
      return createErrorResponse(ErrorCodes.MOD_SAVE_ERROR, error.message);
    }
  },

  ['preview-slot-config']: async (
    common: BaseHandlerArg,
    modPath: string,
    pathData: PathData,
    slotAssignments: Map<string, Map<string, string>>,
    deletedSlots: Map<string, Set<string>>,
  ): HandlerResponse<{ config: string }> => {
    try {
      const config = await SlotChanger.previewRegeneratedConfig(
        modPath,
        pathData,
        slotAssignments,
        deletedSlots,
      );
      return { success: true, config };
    } catch (error) {
      handleError(error, 'preview-slot-config');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['has-slot-backup']: async (
    common: BaseHandlerArg,
    modPath: string,
  ): HandlerResponse<{ exists: boolean }> => {
    try {
      return { success: true, exists: await SlotChanger.hasBackup(modPath) };
    } catch (error) {
      handleError(error, 'has-slot-backup');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['restore-slot-backup']: async (
    common: BaseHandlerArg,
    modPath: string,
  ): HandlerResponse => {
    try {
      await SlotChanger.restoreBackup(modPath);
      return { success: true };
    } catch (error) {
      handleError(error, 'restore-slot-backup');
      return createErrorResponse(ErrorCodes.MOD_SAVE_ERROR, error.message);
    }
  },

  ['is-sound-mod']: async (
    common: BaseHandlerArg,
    modPath: string,
  ): HandlerResponse<{ soundMod: boolean }> => {
    try {
      return {
        success: true,
        soundMod: await SoundAssigner.isSoundMod(modPath),
      };
    } catch (error) {
      handleError(error, 'is-sound-mod');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['get-sound-assign-targets']: async (
    common: BaseHandlerArg,
    soundModPath: string,
    modsPath: string,
  ): HandlerResponse<{
    fighter: string;
    targets: Array<{
      name: string;
      path: string;
      status: Mod['status'];
      slots: string[];
    }>;
  }> => {
    try {
      const { fighters } = await SoundAssigner.readSoundMod(soundModPath);
      const { activeMods, disabledMods } = ModUtils.readAllMods(modsPath);
      const targets: Array<
        Pick<Mod, 'name' | 'path' | 'status'> & { slots: string[] }
      > = [];

      for (const mod of [...activeMods, ...disabledMods]) {
        if (path.resolve(mod.path) === path.resolve(soundModPath)) continue;

        const slots = await SoundAssigner.listModelSlots(mod.path, fighters);
        if (slots.length > 0) {
          targets.push({
            name: mod.name,
            path: mod.path,
            status: mod.status,
            slots,
          });
        }
      }

      return { success: true, fighter: fighters.join(' + '), targets };
    } catch (error) {
      handleError(error, 'get-sound-assign-targets');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['assign-sound-to-model']: async (
    common: BaseHandlerArg,
    soundModPath: string,
    targetModPath: string,
    slot: string,
  ): HandlerResponse<{ copiedFiles: number }> => {
    try {
      const { copiedFiles } = await SoundAssigner.assignToModel(
        soundModPath,
        targetModPath,
        slot,
      );
      return { success: true, copiedFiles };
    } catch (error) {
      handleError(error, 'assign-sound-to-model');
      return createErrorResponse(ErrorCodes.MOD_SAVE_ERROR, error.message);
    }
  },

  ['detect-conflicts']: async (
    common: BaseHandlerArg,
    modsPath: string,
    whitelistPatterns: string[] = [],
  ): HandlerResponse<{
    conflictGroups: {
      fighter: string;
      slot: string;
      conflicts: {
        filePath: string;
        mods: {
          name: string;
          path: string;
        }[];
      }[];
    }[];
    totalConflicts: number;
    activeModsCount: number;
  }> => {
    try {
      const result = ModUtils.readAllMods(modsPath);

      const conflictGroups = await ModUtils.detectConflicts(
        result.activeMods,
        whitelistPatterns,
      );

      const totalConflicts = conflictGroups.reduce(
        (sum, group) => sum + group.conflicts.length,
        0,
      );

      return {
        success: true,
        conflictGroups,
        totalConflicts,
        activeModsCount: result.activeMods.length,
      };
    } catch (error) {
      handleError(error, 'detect-conflicts');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['check-nro-limit']: async (
    common: BaseHandlerArg,
    modsPath: string,
    limit = 64,
  ): HandlerResponse<{
    limit: number;
    totalNroFiles: number;
    exceedsLimit: boolean;
    files: Array<{
      modName: string;
      modPath: string;
      relativePath: string;
    }>;
    activeModsCount: number;
  }> => {
    try {
      const result = ModUtils.readAllMods(modsPath);
      const nroLimitResult = await ModUtils.checkNroLimit(
        result.activeMods,
        limit,
      );

      return {
        success: true,
        ...nroLimitResult,
        activeModsCount: result.activeMods.length,
      };
    } catch (error) {
      handleError(error, 'check-nro-limit');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['check-slot-counts']: async (
    common: BaseHandlerArg,
    modsPath: string,
  ): HandlerResponse<{ issues: SlotCountIssue[] }> => {
    try {
      const result = ModUtils.readAllMods(modsPath);
      return {
        success: true,
        issues: await ModUtils.checkSlotCounts(result.activeMods),
      };
    } catch (error) {
      handleError(error, 'check-slot-counts');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['fix-slot-counts']: async (
    common: BaseHandlerArg,
    modsPath: string,
  ): HandlerResponse<{ fixedMods: number; failedMods: string[] }> => {
    try {
      const result = ModUtils.readAllMods(modsPath);
      return {
        success: true,
        ...(await ModUtils.fixSlotCounts(result.activeMods)),
      };
    } catch (error) {
      handleError(error, 'fix-slot-counts');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['get-mod-sizes']: async (
    common: BaseHandlerArg,
    modPaths: string[],
  ): HandlerResponse<{
    sizes: Record<string, { sizeBytes: number; size: string }>;
  }> => {
    try {
      return { success: true, sizes: await ModUtils.getModSizes(modPaths) };
    } catch (error) {
      handleError(error, 'get-mod-sizes');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['get-mod-slot-counts']: async (
    common: BaseHandlerArg,
    modPath: string,
  ): HandlerResponse<{ slotCounts: ModSlotCount[] }> => {
    try {
      return {
        success: true,
        slotCounts: await ModUtils.getModSlotCounts(modPath),
      };
    } catch (error) {
      handleError(error, 'get-mod-slot-counts');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['set-mod-slot-counts']: async (
    common: BaseHandlerArg,
    modPath: string,
    entries: Array<{ index: number; colorNum: number }>,
  ): HandlerResponse<{ written: boolean }> => {
    try {
      return {
        success: true,
        written: await ModUtils.setModSlotCounts(modPath, entries),
      };
    } catch (error) {
      handleError(error, 'set-mod-slot-counts');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['check-mod-updates']: async (
    common: BaseHandlerArg,
  ): HandlerResponse<{ results: ModUpdateResult[] }> => {
    try {
      const watch = (store.get('modUpdateWatch') || {}) as Record<
        string,
        ModUpdateWatch
      >;
      const results = await PluginUpdateChecker.checkModUpdates(watch);
      return { success: true, results };
    } catch (error) {
      handleError(error, 'check-mod-updates');
      return createErrorResponse(ErrorCodes.MOD_READ_ERROR, error.message);
    }
  },

  ['install-mod-from-path']: async (
    common: BaseHandlerArg,
    sourcePath: string,
    modsPath: string,
    progressId?: string,
  ) => {
    try {
      return await ModUtils.installModFromPath(sourcePath, modsPath, {
        onExtractProgress: progressId
          ? ({ percent }) => {
              if (common.event.sender.isDestroyed()) return;
              common.event.sender.send('mod-download-progress', {
                downloadId: progressId,
                progress: percent,
                receivedBytes: 0,
                totalBytes: 0,
                statusText: 'Extracting mod...',
              });
            }
          : undefined,
      });
    } catch (error) {
      handleError(error, 'install-mod-from-path');
      return createErrorResponse(ErrorCodes.MOD_INSTALL_ERROR, error.message);
    }
  },

  ['handle-files-dropped']: async (common: BaseHandlerArg, filePaths) => {
    try {
      const modsPath = store.get('modsPath') as string | null;
      if (!modsPath) {
        return createErrorResponse(
          ErrorCodes.FOLDER_NOT_FOUND,
          'Mods folder not configured. Please set it in Settings.',
        );
      }

      const results: {
        filePath: string;
        result: any;
      }[] = [];

      for (const filePath of filePaths) {
        try {
          const installResult = await ModUtils.installModFromPath(
            filePath,
            modsPath,
          );

          results.push({ filePath, result: installResult });
        } catch (error) {
          results.push({
            filePath,
            result: { success: false, error: error.message },
          });
        }
      }
      return { success: true, results };
    } catch (error) {
      handleError(error, 'handle-files-dropped');
      return createErrorResponse(ErrorCodes.MOD_INSTALL_ERROR, error.message);
    }
  },
} as const;

export function registerModHandlers(ipcMain: IpcMain) {
  for (const channel of Object.keys(ModHandlers) as Array<
    keyof typeof ModHandlers
  >) {
    const handler = ModHandlers[channel] as GenericHandler;

    ipcMain.handle(channel, (event, ...rest: unknown[]) => {
      return handler({ event }, ...rest);
    });
  }
}
