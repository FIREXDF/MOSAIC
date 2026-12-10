import * as path from 'path';
import * as fs from 'fs';
import * as fsPromises from 'fs/promises';
import * as crypto from 'crypto';
import { app, shell } from 'electron';

import { ModInstallResult } from '../plugins/plugin-update-installer';
import { FileExtractor } from '../utils/file-extractor';
import { resolveVirtualPath } from '../utils/virtual-paths';
import { CONFLICT_WHITELIST_PATTERNS, PATHS } from '../config';
import sharedStore from '../store/store';
import { prcXmlContentsConflict } from './prcxml-conflicts';
import { SlotChanger } from './slot-changer';
import { requestModWarning } from './mod-warnings';
import {
  FIGHTER_SLOT_PATTERN,
  UI_CHARA_DB_PRCXML,
  VANILLA_COLOR_NUM,
  readColorNums,
  setColorNum,
} from './slot-counts';
import PluginUtils from '../plugins/plugin-utils';

interface ModInstallOptions {
  onExtractProgress?: (progress: {
    percent: number;
    fileCount?: number;
    file?: string;
  }) => void;
  isCancelled?: () => boolean;
  deleteSource?: boolean;
}

interface ModInfo {
  display_name: string;
  description: string;
  s_name?: string;
  authors?: string;
  version?: string;
  category?: string;
  url?: string;
}

export interface SlotChanges {
  modifications?: Array<{
    type: string;
    originalSlot?: string | null;
    newSlot?: string;
    files?: Array<any>;
    targetSlot?: string;
  }>;
}

export interface Slot {
  path: string;
  type: 'file' | 'directory';
  name: string;
  parent: string;
}

export interface Mod {
  name: string;
  path: string;
  status: 'active' | 'disabled';
  hash?: string;
  addedAt?: number;
  modifiedAt?: number;
  sizeBytes?: number;
  size?: string;
  folderName?: string;
}

export interface NroLimitCheckResult {
  limit: number;
  totalNroFiles: number;
  exceedsLimit: boolean;
  files: Array<{
    modName: string;
    modPath: string;
    relativePath: string;
  }>;
}

export interface SlotCountIssue {
  index: number;
  fighter: string;
  colorNum: number;
  mods: Array<{
    modName: string;
    modPath: string;
    colorNum: number | null;
  }>;
}

export interface ModSlotCount {
  index: number;
  fighter: string;
  colorNum: number;
  highestSlot: number;
  inPrcxml: boolean;
}

type BatchModState = 'active' | 'disabled';

interface BatchModMove {
  mod: Mod;
  sourcePath: string;
  targetPath: string;
  targetStatus: BatchModState;
  tempPath: string;
}

export default class ModUtils {
  private static readonly batchDuplicateMarker = '.fpp-batch-duplicate-';
  private static readonly arcropolisRootDirectoryNames = new Set([
    'append',
    'assist',
    'boss',
    'camera',
    'campaign',
    'common',
    'effect',
    'enemy',
    'fighter',
    'finalsmash',
    'item',
    'miihat',
    'param',
    'pokemon',
    'prebuilt;',
    'render',
    'snapshot',
    'sound',
    'spirits',
    'stage',
    'standard',
    'stream;',
    'ui',
  ]);

  private static isArchiveMetadataName(name: string): boolean {
    return name === '__MACOSX' || name === '.DS_Store' || name.startsWith('._');
  }

  private static getDisplayModName(folderName: string) {
    const markerIndex = folderName.indexOf(this.batchDuplicateMarker);

    return markerIndex === -1 ? folderName : folderName.slice(0, markerIndex);
  }

  private static normalizeRelativeModPath(relativePath: string): string {
    return relativePath
      .replace(/\\/g, '/')
      .split('/')
      .filter((part) => part && part !== '.')
      .join('/');
  }

  private static pendingScans = new Map<string, Promise<string[]>>();

  private static scanRelativeFilePaths(modPath: string): Promise<string[]> {
    const pending = this.pendingScans.get(modPath);
    if (pending) return pending;

    const scan = this.walkRelativeFilePaths(modPath).finally(() => {
      this.pendingScans.delete(modPath);
    });
    this.pendingScans.set(modPath, scan);
    return scan;
  }

  private static async walkRelativeFilePaths(
    modPath: string,
  ): Promise<string[]> {
    const relativeFilePaths: string[] = [];
    const stack = [modPath];

    while (stack.length > 0) {
      const currentPath = stack.pop();
      if (!currentPath) continue;

      let entries: fs.Dirent[];
      try {
        entries = await fsPromises.readdir(currentPath, {
          withFileTypes: true,
        });
      } catch (error) {
        console.warn('[ModUtils] Failed to scan mod directory:', {
          modPath,
          currentPath,
          error: error?.message || String(error),
        });
        continue;
      }

      entries.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, {
          numeric: true,
          sensitivity: 'base',
        }),
      );

      for (const entry of entries) {
        const fullPath = path.join(currentPath, entry.name);

        if (entry.isFile()) {
          const relativePath = path.relative(modPath, fullPath);
          const normalizedPath = this.normalizeRelativeModPath(relativePath);

          if (normalizedPath) {
            relativeFilePaths.push(normalizedPath);
          }
        }
      }

      for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index];

        if (entry.isDirectory()) {
          stack.push(path.join(currentPath, entry.name));
        }
      }
    }

    return relativeFilePaths;
  }

  private static getConflictGroupMetadata(relativeFilePath: string): {
    fighter: string;
    slot: string;
  } {
    const pathParts = relativeFilePath.split('/');
    const fileName = path.basename(relativeFilePath);
    const charaUiMatch = fileName.match(
      /^chara_\d+_([a-z_]+?)_(\d{2,3})(?:\.[^.]+)$/i,
    );
    const soundMatch = fileName.match(
      /^(?:se|vc)_([a-z0-9_]+?)_(c\d{2,3})\.[^.]+$/i,
    );
    const fighterIndex = pathParts.indexOf('fighter');
    const hasFighterDir =
      fighterIndex !== -1 && fighterIndex < pathParts.length - 2;
    const fighter = hasFighterDir
      ? pathParts[fighterIndex + 1]
      : charaUiMatch?.[1] || soundMatch?.[1] || 'unknown';
    const pathSlot = pathParts
      .slice(hasFighterDir ? fighterIndex + 2 : 0, -1)
      .find((part) => /^c\d{2,3}$/i.test(part));
    const slot =
      pathSlot ||
      (charaUiMatch ? `c${charaUiMatch[2]}` : null) ||
      soundMatch?.[2];

    return {
      fighter,
      slot: slot || 'unknown',
    };
  }

  private static async getDirectorySize(dirPath: string): Promise<number> {
    let total = 0;
    const stack = [dirPath];
    while (stack.length) {
      const currentPath = stack.pop();
      if (!currentPath) continue;

      let entries: fs.Dirent[];
      try {
        entries = await fsPromises.readdir(currentPath, {
          withFileTypes: true,
        });
      } catch {
        continue;
      }

      for (const entry of entries) {
        const fullPath = path.join(currentPath, entry.name);
        if (entry.isDirectory()) {
          stack.push(fullPath);
          continue;
        }

        if (entry.isFile()) {
          try {
            total += (await fsPromises.stat(fullPath)).size;
          } catch {
            // File may still be in the middle of extraction.
          }
        }
      }
    }

    return total;
  }

  static async getModSizes(
    modPaths: string[],
  ): Promise<Record<string, { sizeBytes: number; size: string }>> {
    const sizes = await Promise.all(
      modPaths.map((modPath) => this.getDirectorySize(modPath)),
    );
    return Object.fromEntries(
      modPaths.map((modPath, i) => [
        modPath,
        { sizeBytes: sizes[i], size: PluginUtils.formatFileSize(sizes[i]) },
      ]),
    );
  }

  private static _gatherDirsWithModFiles(rootDir: string): string[] {
    if (this.isArchiveMetadataName(path.basename(rootDir))) {
      return [];
    }

    const checkIfModDir = (dir: string): boolean => {
      if (
        fs.existsSync(path.join(dir, 'config.json')) ||
        fs.existsSync(path.join(dir, 'plugin.nro'))
      ) {
        return true;
      }

      try {
        return fs
          .readdirSync(dir, { withFileTypes: true })
          .some(
            (entry) =>
              entry.isDirectory() &&
              this.arcropolisRootDirectoryNames.has(entry.name.toLowerCase()),
          );
      } catch {
        return false;
      }
    };

    const modDirs: string[] = [];

    if (checkIfModDir(rootDir)) {
      return [rootDir];
    }

    const items = fs
      .readdirSync(rootDir)
      .filter((item) => !this.isArchiveMetadataName(item));

    for (const item of items) {
      const itemPath = path.join(rootDir, item);
      const stats = fs.statSync(itemPath);

      if (stats.isDirectory()) {
        if (checkIfModDir(itemPath)) {
          modDirs.push(itemPath);
        } else {
          const nested = this._gatherDirsWithModFiles(itemPath);
          modDirs.push(...nested);
        }
      }
    }

    return modDirs;
  }

  private static findArchiveUltimateRoot(
    rootDir: string,
  ): { ultimateDir: string; modsDir: string } | null {
    const queue = [rootDir];

    while (queue.length > 0) {
      const currentDir = queue.shift()!;
      const childDirs = fs
        .readdirSync(currentDir, { withFileTypes: true })
        .filter(
          (entry) =>
            entry.isDirectory() && !this.isArchiveMetadataName(entry.name),
        );

      const modsEntry = childDirs.find(
        (entry) => entry.name.toLowerCase() === 'mods',
      );
      if (modsEntry) {
        return {
          ultimateDir: currentDir,
          modsDir: path.join(currentDir, modsEntry.name),
        };
      }

      queue.push(
        ...childDirs.map((entry) => path.join(currentDir, entry.name)),
      );
    }

    return null;
  }

  private static async installArchiveUltimateFolders(
    archiveUltimateDir: string,
    modsPath: string,
    isCancelled?: () => boolean,
  ) {
    const siblingDirs = (
      await fsPromises.readdir(archiveUltimateDir, { withFileTypes: true })
    ).filter(
      (entry) =>
        entry.isDirectory() &&
        !this.isArchiveMetadataName(entry.name) &&
        !['mods', 'arcropolis'].includes(entry.name.toLowerCase()),
    );

    if (siblingDirs.length === 0) {
      return;
    }

    if (path.basename(modsPath).toLowerCase() !== 'mods') {
      console.warn(
        '[installFromArchive] Mods folder is not named "mods", skipping ultimate folders:',
        siblingDirs.map((entry) => entry.name),
      );
      return;
    }

    const userUltimateDir = path.dirname(modsPath);
    for (const entry of siblingDirs) {
      await this.copyRecursive(
        path.join(archiveUltimateDir, entry.name),
        path.join(userUltimateDir, entry.name),
        isCancelled,
      );
    }
  }

  static getDisabledModsFolder(activeModsPath) {
    activeModsPath = resolveVirtualPath(activeModsPath);
    const parentDir = path.dirname(activeModsPath);
    return path.join(parentDir, '{disabled_mod}');
  }

  static readModsFromFolder(
    folderPath: string,
    status: 'active' | 'disabled' = 'active',
  ) {
    const requestedFolderPath = folderPath;
    folderPath = resolveVirtualPath(folderPath);

    const mods: Mod[] = [];

    if (!fs.existsSync(folderPath)) {
      console.warn('[ModUtils] Mods folder does not exist:', {
        requestedPath: requestedFolderPath,
        resolvedPath: folderPath,
        status,
      });
      return mods;
    }

    try {
      const entries = fs.readdirSync(folderPath, { withFileTypes: true });

      entries.forEach((entry) => {
        if (entry.isDirectory()) {
          const modPath = path.join(folderPath, entry.name);
          let addedAt = 0;
          let modifiedAt = 0;

          try {
            const stats = fs.statSync(modPath);
            addedAt =
              stats.birthtimeMs && stats.birthtimeMs > 0
                ? stats.birthtimeMs
                : stats.ctimeMs;
            modifiedAt = stats.mtimeMs;
          } catch (error) {
            console.warn('[ModUtils] Failed to read mod timestamps:', {
              modPath,
              error: error?.message || String(error),
            });
          }

          const displayName = this.getDisplayModName(entry.name);
          const hash = crypto
            .createHash('sha256')
            .update(`${status}:${entry.name}`)
            .digest('hex')
            .substring(0, 12);
          mods.push({
            name: displayName,
            path: modPath,
            status: status,
            hash,
            addedAt,
            modifiedAt,
            folderName: entry.name,
          });
        }
      });
    } catch (error) {
      console.error('[ModUtils] Error reading mods folder:', {
        requestedPath: requestedFolderPath,
        resolvedPath: folderPath,
        status,
        error: error?.message || String(error),
      });
    }

    return mods;
  }

  static getPreviewImagePath(modPath: string) {
    try {
      for (const extension of ['webp', 'jpg', 'jpeg', 'png']) {
        const previewPath = path.join(modPath, `preview.${extension}`);
        if (fs.existsSync(previewPath)) return previewPath;
      }

      return null;
    } catch (error) {
      console.error('Error getting preview path:', error);
      return null;
    }
  }

  static pathToFileUrl(filePath: string) {
    if (!filePath) return null;

    const normalizedPath = filePath.replace(/\\/g, '/');
    return 'file://' + normalizedPath;
  }

  static readModInfo(modPath: string): ModInfo | null {
    try {
      const infoPath = path.join(modPath, 'info.toml');

      if (!fs.existsSync(infoPath)) {
        return null;
      }

      const content = fs.readFileSync(infoPath, 'utf8');

      const info: Partial<ModInfo> = {};
      const lines = content.split('\n');

      let currentKey: string | null = null;
      let multilineValue = '';
      let inMultiline = false;

      lines.forEach((line: string) => {
        const originalLine = line;
        line = line.trim();

        if (!inMultiline && (!line || line.startsWith('#'))) return;

        const tripleQuoteCount = (line.match(/"""/g) || []).length;

        if (tripleQuoteCount > 0) {
          if (!inMultiline) {
            const equalsIndex = line.indexOf('=');

            if (equalsIndex !== -1) {
              currentKey = line.substring(0, equalsIndex).trim();
              inMultiline = true;

              const afterEquals = line.substring(equalsIndex + 1).trim();

              if (afterEquals === '"""') {
              } else if (tripleQuoteCount === 2) {
                const startQuote = afterEquals.indexOf('"""');
                const endQuote = afterEquals.lastIndexOf('"""');
                if (
                  startQuote !== -1 &&
                  endQuote !== -1 &&
                  startQuote !== endQuote
                ) {
                  info[currentKey] = afterEquals.substring(
                    startQuote + 3,
                    endQuote,
                  );
                  inMultiline = false;
                  currentKey = null;
                }
              }
            }
          } else {
            if (currentKey && (line === '"""' || line.endsWith('"""'))) {
              info[currentKey] = multilineValue.trim();
              multilineValue = '';
              inMultiline = false;
              currentKey = null;
            }
          }
        } else if (inMultiline) {
          multilineValue += originalLine + '\n';
        } else if (line.includes('=')) {
          const equalsIndex = line.indexOf('=');
          const key = line.substring(0, equalsIndex).trim();
          let value = line.substring(equalsIndex + 1).trim();

          if (value.startsWith('"') && value.endsWith('"')) {
            try {
              value = JSON.parse(value);
            } catch {
              value = value.slice(1, -1);
            }
          }

          info[key] = value;
        }
      });

      return info as ModInfo;
    } catch (error) {
      console.error('Error reading mod info:', error);
      return null;
    }
  }

  static readAllMods(activeModsPath: string) {
    activeModsPath = resolveVirtualPath(activeModsPath);
    const activeMods = this.readModsFromFolder(activeModsPath, 'active');

    const disabledModsPath = this.getDisabledModsFolder(activeModsPath);
    const disabledMods = this.readModsFromFolder(disabledModsPath, 'disabled');

    return {
      activeMods,
      disabledMods,
    };
  }

  private static createTempPath(sourcePath: string, label: string) {
    const parentDir = path.dirname(sourcePath);
    const safeLabel = label.replace(/[^a-z0-9._-]/gi, '_');
    let candidate = path.join(
      parentDir,
      `.fpp_batch_${Date.now()}_${Math.random().toString(36).slice(2)}_${safeLabel}`,
    );

    while (fs.existsSync(candidate)) {
      candidate = path.join(
        parentDir,
        `.fpp_batch_${Date.now()}_${Math.random().toString(36).slice(2)}_${safeLabel}`,
      );
    }

    return candidate;
  }

  private static createBatchDuplicatePath(
    targetBasePath: string,
    modName: string,
  ) {
    const safeLabel = modName.replace(/[^a-z0-9._-]/gi, '_');
    let candidate = path.join(
      targetBasePath,
      `${modName}${this.batchDuplicateMarker}${Date.now()}_${Math.random()
        .toString(36)
        .slice(2)}_${safeLabel}`,
    );

    while (fs.existsSync(candidate)) {
      candidate = path.join(
        targetBasePath,
        `${modName}${this.batchDuplicateMarker}${Date.now()}_${Math.random()
          .toString(36)
          .slice(2)}_${safeLabel}`,
      );
    }

    return candidate;
  }

  private static rollbackBatchMoves(moves: BatchModMove[]) {
    for (let i = moves.length - 1; i >= 0; i -= 1) {
      const move = moves[i];

      try {
        if (fs.existsSync(move.tempPath)) {
          fs.renameSync(move.tempPath, move.sourcePath);
        } else if (fs.existsSync(move.targetPath)) {
          fs.renameSync(move.targetPath, move.sourcePath);
        }
      } catch (error) {
        console.error('[ModUtils] Failed to rollback batch move:', error);
      }
    }
  }

  static applyModBatchState(activeModsPath: string, enabledModNames: string[]) {
    activeModsPath = resolveVirtualPath(activeModsPath);
    const { activeMods, disabledMods } = this.readAllMods(activeModsPath);
    const enabledSet = new Set(enabledModNames);
    const disabledModsPath = this.getDisabledModsFolder(activeModsPath);

    const allMods = [...activeMods, ...disabledMods];
    const nameCounts = new Map<string, number>();

    for (const mod of allMods) {
      nameCounts.set(mod.name, (nameCounts.get(mod.name) || 0) + 1);
    }

    const plannedMoves: BatchModMove[] = [];
    const reservedTargetPaths = new Set<string>();

    for (const mod of allMods) {
      const hasDuplicateName = (nameCounts.get(mod.name) || 0) > 1;
      const folderName = mod.folderName || path.basename(mod.path);
      const isBatchDuplicateFolder = folderName.includes(
        this.batchDuplicateMarker,
      );
      const shouldBeActive =
        enabledSet.has(mod.path) ||
        enabledSet.has(folderName) ||
        (enabledSet.has(`active:${mod.name}`) &&
          (mod.status === 'active' || isBatchDuplicateFolder)) ||
        (!hasDuplicateName && enabledSet.has(mod.name));
      const shouldMove =
        (mod.status === 'active' && !shouldBeActive) ||
        (mod.status === 'disabled' && shouldBeActive);

      if (!shouldMove) {
        continue;
      }

      const targetStatus: BatchModState = shouldBeActive
        ? 'active'
        : 'disabled';
      const targetBasePath =
        targetStatus === 'active' ? activeModsPath : disabledModsPath;
      let targetPath = path.join(targetBasePath, mod.name);

      while (fs.existsSync(targetPath) || reservedTargetPaths.has(targetPath)) {
        targetPath = this.createBatchDuplicatePath(targetBasePath, mod.name);
      }

      reservedTargetPaths.add(targetPath);

      plannedMoves.push({
        mod,
        sourcePath: mod.path,
        targetPath,
        targetStatus,
        tempPath: this.createTempPath(mod.path, mod.name),
      });
    }

    if (plannedMoves.some((move) => move.targetStatus === 'active')) {
      fs.mkdirSync(activeModsPath, { recursive: true });
    }

    if (plannedMoves.some((move) => move.targetStatus === 'disabled')) {
      fs.mkdirSync(disabledModsPath, { recursive: true });
    }

    const stagedMoves: BatchModMove[] = [];
    const finalizedMoves: BatchModMove[] = [];

    try {
      for (const move of plannedMoves) {
        fs.renameSync(move.sourcePath, move.tempPath);
        stagedMoves.push(move);
      }

      for (const move of stagedMoves) {
        fs.renameSync(move.tempPath, move.targetPath);
        finalizedMoves.push(move);
      }
    } catch (error) {
      this.rollbackBatchMoves(finalizedMoves);
      this.rollbackBatchMoves(
        stagedMoves.filter((move) => !finalizedMoves.includes(move)),
      );
      throw error;
    }

    return this.readAllMods(activeModsPath);
  }

  static async detectConflicts(
    activeMods: Mod[],
    whitelistPatterns: string[] = [],
  ) {
    const conflictGroups: Map<
      string,
      {
        fighter: string;
        slot: string;
        conflicts: {
          filePath: string;
          mods: { name: string; path: string }[];
        }[];
      }
    > = new Map();

    const fileToMods = new Map<
      string,
      Array<{
        modIndex: number;
        modName: string;
        modPath: string;
      }>
    >();

    const allWhitelistPatterns = [
      ...CONFLICT_WHITELIST_PATTERNS,
      ...whitelistPatterns,
    ];

    const scanResults = await Promise.all(
      activeMods.map(async (mod, modIndex) => {
        if (mod.path && fs.existsSync(mod.path)) {
          return {
            modIndex,
            files: await this.scanRelativeFilePaths(mod.path),
          };
        }

        return {
          modIndex,
          files: [],
        };
      }),
    );

    function _addToFileMap(modIndex: number, filePath: string) {
      const normalizedFilePath = ModUtils.normalizeRelativeModPath(filePath);

      if (!normalizedFilePath) {
        return;
      }

      if (
        allWhitelistPatterns.some((pattern) => {
          const regex = new RegExp(pattern, 'i');
          return regex.test(normalizedFilePath);
        })
      ) {
        return;
      }

      if (!fileToMods.has(normalizedFilePath)) {
        fileToMods.set(normalizedFilePath, []);
      }

      const fileList = fileToMods.get(normalizedFilePath);

      if (fileList) {
        fileList.push({
          modIndex,
          modName: activeMods[modIndex].name,
          modPath: activeMods[modIndex].path,
        });
      }
    }

    for (const scanResult of scanResults) {
      for (const relativeFilePath of scanResult.files) {
        _addToFileMap(scanResult.modIndex, relativeFilePath);
      }
    }

    for (const [filePath, modsList] of fileToMods) {
      let conflictingMods = modsList;

      if (modsList.length > 1 && filePath.toLowerCase().endsWith('.prcxml')) {
        const contents = await Promise.all(
          modsList.map(async (mod) => {
            try {
              return await fsPromises.readFile(
                path.join(mod.modPath, filePath),
                'utf8',
              );
            } catch {
              return null;
            }
          }),
        );
        const conflictingIndexes = new Set<number>();

        for (let first = 0; first < modsList.length; first++) {
          for (let second = first + 1; second < modsList.length; second++) {
            const firstContent = contents[first];
            const secondContent = contents[second];
            const hasConflict =
              firstContent === null ||
              secondContent === null ||
              prcXmlContentsConflict(firstContent, secondContent);

            if (hasConflict) {
              conflictingIndexes.add(first);
              conflictingIndexes.add(second);
            }
          }
        }

        conflictingMods = modsList.filter((_, index) =>
          conflictingIndexes.has(index),
        );
      }

      if (conflictingMods.length > 1) {
        const { fighter, slot } = this.getConflictGroupMetadata(filePath);
        const groupKey = `${fighter}-${slot}`;

        if (!conflictGroups.has(groupKey)) {
          conflictGroups.set(groupKey, {
            fighter,
            slot,
            conflicts: [],
          });
        }

        conflictGroups.get(groupKey)!.conflicts.push({
          filePath: filePath,
          mods: conflictingMods.map((m) => ({
            name: m.modName,
            path: m.modPath,
          })),
        });
      }
    }

    return Array.from(conflictGroups.values()).sort((groupA, groupB) => {
      if (groupA.fighter === groupB.fighter) {
        return groupA.slot.localeCompare(groupB.slot);
      }

      if (groupA.fighter === 'unknown') return 1;
      if (groupB.fighter === 'unknown') return -1;

      return groupA.fighter.localeCompare(groupB.fighter);
    });
  }

  static async checkNroLimit(
    activeMods: Mod[],
    limit = 64,
  ): Promise<NroLimitCheckResult> {
    const files: NroLimitCheckResult['files'] = [];

    const scanResults = await Promise.all(
      activeMods.map(async (mod) => {
        if (!mod.path || !fs.existsSync(mod.path)) {
          return { mod, files: [] };
        }

        return {
          mod,
          files: await this.scanRelativeFilePaths(mod.path),
        };
      }),
    );

    for (const scanResult of scanResults) {
      for (const relativePath of scanResult.files) {
        if (!relativePath.toLowerCase().endsWith('.nro')) {
          continue;
        }

        files.push({
          modName: scanResult.mod.name,
          modPath: scanResult.mod.path,
          relativePath: this.normalizeRelativeModPath(relativePath),
        });
      }
    }

    files.sort((a, b) => {
      const modDelta = a.modName.localeCompare(b.modName, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
      if (modDelta !== 0) return modDelta;

      return a.relativePath.localeCompare(b.relativePath, undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    });

    return {
      limit,
      totalNroFiles: files.length,
      exceedsLimit: files.length > limit,
      files,
    };
  }

  private static async readModSlotCounts(
    modPath: string,
    fighterIndexes: Map<string, number>,
  ): Promise<Map<number, number>> {
    const slotCounts = new Map<number, number>();

    for (const relativePath of await this.scanRelativeFilePaths(modPath)) {
      const match = this.normalizeRelativeModPath(relativePath)
        .toLowerCase()
        .match(FIGHTER_SLOT_PATTERN);
      if (!match) continue;

      const colorNum = parseInt(match[2]) + 1;
      for (const name of SlotChanger.getPrcxmlGroup(match[1])) {
        const index = fighterIndexes.get(name);
        if (index !== undefined && colorNum > (slotCounts.get(index) ?? 0)) {
          slotCounts.set(index, colorNum);
        }
      }
    }

    return slotCounts;
  }

  private static async readModColorNums(
    modPath: string,
    fighterIndexes: Map<string, number>,
  ): Promise<Map<number, number>> {
    try {
      const content = await fsPromises.readFile(
        path.join(modPath, UI_CHARA_DB_PRCXML),
        'utf8',
      );
      return readColorNums(content, fighterIndexes);
    } catch {
      return new Map();
    }
  }

  private static async writeModColorNums(
    modPath: string,
    entries: Array<[number, number]>,
    fighterIndexes: Map<string, number>,
  ): Promise<boolean> {
    const prcxmlPath = path.join(modPath, UI_CHARA_DB_PRCXML);
    let content: string | null = await fsPromises.readFile(
      fs.existsSync(prcxmlPath)
        ? prcxmlPath
        : path.join(PATHS.dataDir(), 'ui_chara_db.prcxml'),
      'utf8',
    );

    for (const [index, colorNum] of entries) {
      content =
        content && setColorNum(content, index, colorNum, fighterIndexes);
    }
    if (!content) return false;

    await fsPromises.mkdir(path.dirname(prcxmlPath), { recursive: true });
    await fsPromises.writeFile(prcxmlPath, content, 'utf8');
    return true;
  }

  static async checkSlotCounts(activeMods: Mod[]): Promise<SlotCountIssue[]> {
    const fighterIndexes = await SlotChanger.readFighterIndexes();
    const fighterNames = new Map(
      [...fighterIndexes].map(([name, index]) => [index, name]),
    );
    const highestSlots = new Map<
      number,
      { colorNum: number; modIndex: number }
    >();
    const modColorNums = new Map<number, Map<number, number>>();

    await Promise.all(
      activeMods.map(async (mod, modIndex) => {
        if (!mod.path || !fs.existsSync(mod.path)) return;

        for (const [index, colorNum] of await this.readModSlotCounts(
          mod.path,
          fighterIndexes,
        )) {
          const highest = highestSlots.get(index);
          if (
            colorNum > (highest?.colorNum ?? VANILLA_COLOR_NUM) ||
            (colorNum === highest?.colorNum && modIndex < highest.modIndex)
          ) {
            highestSlots.set(index, { colorNum, modIndex });
          }
        }

        for (const [index, colorNum] of await this.readModColorNums(
          mod.path,
          fighterIndexes,
        )) {
          if (!modColorNums.has(index)) modColorNums.set(index, new Map());
          modColorNums.get(index)!.set(modIndex, colorNum);
        }
      }),
    );

    const issues: SlotCountIssue[] = [];

    for (const index of new Set([
      ...highestSlots.keys(),
      ...modColorNums.keys(),
    ])) {
      const colorNums = modColorNums.get(index) || new Map<number, number>();
      const highestSlot = highestSlots.get(index);
      const colorNum = Math.max(
        VANILLA_COLOR_NUM,
        highestSlot?.colorNum ?? 0,
        ...colorNums.values(),
      );
      const mods = [...colorNums]
        .filter(([, modColorNum]) => modColorNum < colorNum)
        .sort(([a], [b]) => a - b)
        .map(([modIndex, modColorNum]) => ({
          modIndex,
          colorNum: modColorNum as number | null,
        }));

      if (colorNums.size === 0 && highestSlot) {
        mods.push({ modIndex: highestSlot.modIndex, colorNum: null });
      }
      if (mods.length === 0) continue;

      issues.push({
        index,
        fighter: fighterNames.get(index) || String(index),
        colorNum,
        mods: mods.map((mod) => ({
          modName: activeMods[mod.modIndex].name,
          modPath: activeMods[mod.modIndex].path,
          colorNum: mod.colorNum,
        })),
      });
    }

    return issues.sort((a, b) => a.fighter.localeCompare(b.fighter));
  }

  static async fixSlotCounts(
    activeMods: Mod[],
  ): Promise<{ fixedMods: number; failedMods: string[] }> {
    const fighterIndexes = await SlotChanger.readFighterIndexes();
    const updates = new Map<string, Array<[number, number]>>();

    for (const issue of await this.checkSlotCounts(activeMods)) {
      for (const mod of issue.mods) {
        if (!updates.has(mod.modPath)) updates.set(mod.modPath, []);
        updates.get(mod.modPath)!.push([issue.index, issue.colorNum]);
      }
    }

    const failedMods: string[] = [];

    for (const [modPath, entries] of updates) {
      if (!(await this.writeModColorNums(modPath, entries, fighterIndexes))) {
        failedMods.push(path.basename(modPath));
      }
    }

    return { fixedMods: updates.size - failedMods.length, failedMods };
  }

  static async getModSlotCounts(modPath: string): Promise<ModSlotCount[]> {
    const fighterIndexes = await SlotChanger.readFighterIndexes();
    const fighterNames = new Map(
      [...fighterIndexes].map(([name, index]) => [index, name]),
    );
    const slotCounts = await this.readModSlotCounts(modPath, fighterIndexes);
    const colorNums = await this.readModColorNums(modPath, fighterIndexes);

    return [...new Set([...slotCounts.keys(), ...colorNums.keys()])]
      .map((index) => ({
        index,
        fighter: fighterNames.get(index) || String(index),
        colorNum:
          colorNums.get(index) ??
          Math.max(VANILLA_COLOR_NUM, slotCounts.get(index) ?? 0),
        highestSlot: (slotCounts.get(index) ?? 0) - 1,
        inPrcxml: colorNums.has(index),
      }))
      .sort((a, b) => a.fighter.localeCompare(b.fighter));
  }

  static async setModSlotCounts(
    modPath: string,
    entries: Array<{ index: number; colorNum: number }>,
  ): Promise<boolean> {
    const invalid = entries.some(
      (entry) =>
        !Number.isInteger(entry.colorNum) ||
        entry.colorNum < 1 ||
        entry.colorNum > 255,
    );
    if (invalid) throw new Error('Slot count must be between 1 and 255');

    return this.writeModColorNums(
      modPath,
      entries.map((entry) => [entry.index, entry.colorNum]),
      await SlotChanger.readFighterIndexes(),
    );
  }

  static copyRecursiveSync(src, dest) {
    const exists = fs.existsSync(src);
    const stats = exists && fs.statSync(src);
    const isDirectory = stats && stats.isDirectory();

    if (isDirectory) {
      if (!fs.existsSync(dest)) {
        fs.mkdirSync(dest, { recursive: true });
      }

      fs.readdirSync(src).forEach((childItemName) => {
        this.copyRecursiveSync(
          path.join(src, childItemName),
          path.join(dest, childItemName),
        );
      });
    } else {
      fs.copyFileSync(src, dest);
    }
  }

  static async copyRecursive(
    src: string,
    dest: string,
    isCancelled?: () => boolean,
  ) {
    if (isCancelled?.()) {
      throw new Error('Installation cancelled');
    }

    const stats = await fsPromises.stat(src);

    if (stats.isDirectory()) {
      await fsPromises.mkdir(dest, { recursive: true });

      const children = (await fsPromises.readdir(src)).filter(
        (childItemName) => !this.isArchiveMetadataName(childItemName),
      );
      for (const childItemName of children) {
        if (isCancelled?.()) {
          throw new Error('Installation cancelled');
        }

        await this.copyRecursive(
          path.join(src, childItemName),
          path.join(dest, childItemName),
          isCancelled,
        );
      }
    } else {
      await fsPromises.copyFile(src, dest);
    }
  }

  static async findTextFiles(modPath: string): Promise<string[]> {
    const textFiles: string[] = [];
    const directories = [modPath];

    while (directories.length > 0) {
      const currentDirectory = directories.pop()!;
      const entries = await fsPromises.readdir(currentDirectory, {
        withFileTypes: true,
      });

      for (const entry of entries) {
        const entryPath = path.join(currentDirectory, entry.name);
        if (entry.isDirectory()) {
          directories.push(entryPath);
        } else if (
          entry.isFile() &&
          path.extname(entry.name).toLowerCase() === '.txt'
        ) {
          textFiles.push(path.relative(modPath, entryPath).replace(/\\/g, '/'));
        }
      }
    }

    return textFiles.sort((a, b) => a.localeCompare(b));
  }

  static confirmReplaceMod(modName: string): Promise<boolean> {
    return requestModWarning('replace', modName);
  }

  static async writeModFolder(
    modPath: string,
    fill: (stagingPath: string) => Promise<void>,
  ) {
    const parentDir = path.dirname(modPath);
    const modName = path.basename(modPath);
    const stagingPath = path.join(parentDir, `.${modName}.fp-installing`);
    const oldPath = path.join(parentDir, `.${modName}.fp-old`);

    await fsPromises.rm(stagingPath, { recursive: true, force: true });

    try {
      await fill(stagingPath);

      await fsPromises.rm(oldPath, { recursive: true, force: true });
      const hadOld = fs.existsSync(modPath);
      if (hadOld) {
        await fsPromises.rename(modPath, oldPath);
      }

      try {
        await fsPromises.rename(stagingPath, modPath);
      } catch (error) {
        if (hadOld) {
          await fsPromises.rename(oldPath, modPath);
        }
        throw error;
      }

      if (hadOld) {
        try {
          await shell.trashItem(oldPath);
        } catch {
          await fsPromises
            .rm(oldPath, { recursive: true, force: true })
            .catch((err) =>
              console.warn('[writeModFolder] Failed to remove old mod:', err),
            );
        }
      }
    } catch (error) {
      await fsPromises
        .rm(stagingPath, { recursive: true, force: true })
        .catch(() => {});
      throw error;
    }
  }

  static async installFromArchive(
    sourceArchivePath: string,
    modsPath: string,
    options: ModInstallOptions = {},
  ) {
    let tempExtractDir: string | null;

    console.log(
      '[installFromArchive] Installing mod from archive:',
      sourceArchivePath,
    );

    tempExtractDir = path.join(
      app.getPath('temp'),
      'fightplanner-extract',
      `mod-${Date.now()}`,
    );

    await fsPromises.mkdir(tempExtractDir, { recursive: true });
    if (options.isCancelled?.()) {
      throw new Error('Installation cancelled');
    }

    const estimatedSize =
      await FileExtractor.estimateArchiveUncompressedSize(sourceArchivePath);
    let lastProgress = -1;
    let lastLoggedProgress = -1;

    const reportProgress = (
      percent: number,
      file?: string,
      source: 'initial' | 'poll' | 'node-7z' | 'complete' = 'node-7z',
      extractedSize?: number,
    ) => {
      const nextProgress = Math.max(0, Math.min(100, Math.round(percent)));
      if (nextProgress <= lastProgress && nextProgress !== 100) return;

      lastProgress = nextProgress;
      if (
        nextProgress === 0 ||
        nextProgress === 100 ||
        nextProgress - lastLoggedProgress >= 5
      ) {
        lastLoggedProgress = nextProgress;
      }
      options.onExtractProgress?.({ percent: nextProgress, file });
    };

    reportProgress(0, undefined, 'initial');
    let polling = false;
    let extractionDone = false;
    const progressTimer = setInterval(async () => {
      if (polling || options.isCancelled?.()) return;
      if (estimatedSize <= 0) return;

      polling = true;
      const extractedSize = await this.getDirectorySize(tempExtractDir!);
      polling = false;
      if (extractionDone) return;
      const percent = Math.min(95, (extractedSize / estimatedSize) * 100);
      reportProgress(percent, undefined, 'poll', extractedSize);
    }, 250);

    try {
      try {
        await FileExtractor.extractArchive(sourceArchivePath, tempExtractDir, {
          isCancelled: options.isCancelled,
          onProgress: ({ percent, file }) => {
            if (options.isCancelled?.()) return;
            reportProgress(percent >= 100 ? 95 : percent, file, 'node-7z');
          },
        });
      } finally {
        extractionDone = true;
        clearInterval(progressTimer);
      }
    } catch (error) {
      try {
        await fsPromises.rm(tempExtractDir, { recursive: true, force: true });
      } catch (cleanupError) {
        console.warn(
          '[installFromArchive] Failed to cleanup cancelled extraction:',
          cleanupError.message,
        );
      }
      throw error;
    }

    if (options.isCancelled?.()) {
      throw new Error('Installation cancelled');
    }

    reportProgress(
      100,
      undefined,
      'complete',
      await this.getDirectorySize(tempExtractDir),
    );
    if (options.isCancelled?.()) {
      throw new Error('Installation cancelled');
    }

    const extractedItems = (await fsPromises.readdir(tempExtractDir)).filter(
      (item) => !this.isArchiveMetadataName(item),
    );
    let isSingleFolderExtract = false;

    if (extractedItems.length === 1) {
      const firstItemStat = await fsPromises.stat(
        path.join(tempExtractDir, extractedItems[0]),
      );
      isSingleFolderExtract = firstItemStat.isDirectory();
    }

    const topLevelModDir = isSingleFolderExtract
      ? path.join(tempExtractDir, extractedItems[0])
      : tempExtractDir;

    const resultingMods: {
      modPath: string;
      modName: string;
    }[] = [];

    const archiveUltimateRoot = this.findArchiveUltimateRoot(tempExtractDir);
    let dirsWithModFiles: string[];

    if (archiveUltimateRoot) {
      await this.installArchiveUltimateFolders(
        archiveUltimateRoot.ultimateDir,
        modsPath,
        options.isCancelled,
      );

      dirsWithModFiles = this._gatherDirsWithModFiles(
        archiveUltimateRoot.modsDir,
      );
      if (!dirsWithModFiles.length) {
        dirsWithModFiles = (
          await fsPromises.readdir(archiveUltimateRoot.modsDir, {
            withFileTypes: true,
          })
        )
          .filter(
            (entry) =>
              entry.isDirectory() && !this.isArchiveMetadataName(entry.name),
          )
          .map((entry) => path.join(archiveUltimateRoot.modsDir, entry.name));
      }
    } else {
      dirsWithModFiles = this._gatherDirsWithModFiles(tempExtractDir);
    }

    let declinedCount = 0;

    async function _prepareModPath(modDirectory: string) {
      if (options.isCancelled?.()) {
        throw new Error('Installation cancelled');
      }

      const modName = path.basename(modDirectory);
      const modPath = path.join(modsPath, modName);

      if (
        fs.existsSync(modPath) &&
        !(await ModUtils.confirmReplaceMod(modName))
      ) {
        declinedCount++;
        return null;
      }

      resultingMods.push({
        modPath,
        modName,
      });

      return modPath;
    }

    if (!dirsWithModFiles.length && !archiveUltimateRoot) {
      const modPath = await _prepareModPath(tempExtractDir);
      if (modPath) {
        await this.writeModFolder(modPath, (stagingPath) =>
          this.copyRecursive(tempExtractDir, stagingPath, options.isCancelled),
        );
      }
    } else {
      for (const dir of dirsWithModFiles) {
        if (options.isCancelled?.()) {
          throw new Error('Installation cancelled');
        }

        const finalModPath = await _prepareModPath(dir);
        if (!finalModPath) continue;

        await this.writeModFolder(finalModPath, async (modPath) => {
          await this.copyRecursive(dir, modPath, options.isCancelled);

          if (dir !== topLevelModDir) {
            const infoTomlSource = path.join(topLevelModDir, 'info.toml');
            const infoTomlDest = path.join(modPath, 'info.toml');

            try {
              await fsPromises.access(infoTomlSource);
              try {
                await fsPromises.access(infoTomlDest);
              } catch {
                await fsPromises.copyFile(infoTomlSource, infoTomlDest);
              }
            } catch {}

            const topLevelTextFiles = (
              await fsPromises.readdir(topLevelModDir, { withFileTypes: true })
            ).filter(
              (entry) =>
                entry.isFile() &&
                path.extname(entry.name).toLowerCase() === '.txt',
            );

            for (const textFile of topLevelTextFiles) {
              const textFileSource = path.join(topLevelModDir, textFile.name);
              const textFileDest = path.join(modPath, textFile.name);

              try {
                await fsPromises.access(textFileDest);
              } catch {
                await fsPromises.copyFile(textFileSource, textFileDest);
              }
            }

            for (const extension of ['webp', 'jpg', 'jpeg', 'png']) {
              const previewName = `preview.${extension}`;
              const previewSource = path.join(topLevelModDir, previewName);
              const previewDest = path.join(modPath, previewName);
              try {
                await fsPromises.access(previewSource);
                await fsPromises.copyFile(
                  previewSource,
                  previewDest,
                  fs.constants.COPYFILE_EXCL,
                );
                break;
              } catch {}
            }
          }
        });
      }
    }

    if (tempExtractDir) {
      try {
        await fsPromises.rm(tempExtractDir, { recursive: true, force: true });
      } catch (err) {
        console.warn(
          '[installFromArchive] Failed to cleanup temp directory:',
          err.message,
        );
      }
    }

    if (options.deleteSource) {
      try {
        await fsPromises.unlink(sourceArchivePath);
      } catch (err) {
        console.warn(
          '[installFromArchive] Failed to delete original archive:',
          err.message,
        );
      }
    }

    if (!resultingMods.length && declinedCount > 0) {
      throw new Error('Installation cancelled');
    }

    return resultingMods;
  }

  static async installFromDirectory(sourceDirPath: string, modsPath: string) {
    modsPath = resolveVirtualPath(modsPath);
    const modName = path.basename(sourceDirPath);
    const modPath = path.join(modsPath, modName);

    if (path.resolve(sourceDirPath) === path.resolve(modPath)) {
      throw new Error('This folder is already in the mods folder');
    }

    if (fs.existsSync(modPath) && !(await this.confirmReplaceMod(modName))) {
      throw new Error('Installation cancelled');
    }

    await this.writeModFolder(modPath, (stagingPath) =>
      this.copyRecursive(sourceDirPath, stagingPath),
    );

    return { modPath, modName };
  }

  static async installModFromPath(
    sourcePath: string,
    modsPath: string,
    options: ModInstallOptions = {},
  ): Promise<ModInstallResult> {
    try {
      modsPath = resolveVirtualPath(modsPath);
      if (!fs.existsSync(sourcePath)) {
        throw new Error(`Source path does not exist: ${sourcePath}`);
      }

      if (!modsPath) {
        throw new Error(
          'Mods folder not configured. Please set it in Settings.',
        );
      }

      if (!fs.existsSync(modsPath)) {
        throw new Error('Mods folder does not exist');
      }

      const stats = fs.statSync(sourcePath);
      const isDirectory = stats.isDirectory();
      const ext = path.extname(sourcePath).toLowerCase();
      const isArchive = ['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext);

      let resultingMods: Awaited<ReturnType<typeof this.installFromArchive>>;

      if (isArchive) {
        resultingMods = await this.installFromArchive(
          sourcePath,
          modsPath,
          options,
        );
      } else if (isDirectory) {
        resultingMods = [await this.installFromDirectory(sourcePath, modsPath)];
      } else {
        throw new Error(
          'Source path must be an archive file (.zip, .rar, .7z, etc.) or a directory',
        );
      }

      for (let i = 0; i < resultingMods.length; i++) {
        const { modPath, modName } = resultingMods[i];

        if (/^mod-\d+$/.test(modName) && fs.existsSync(modPath)) {
          const modInfo = this.readModInfo(modPath);

          if (modInfo) {
            const newName = modInfo.s_name || modInfo.display_name;

            if (newName) {
              const sanitizedName = newName
                .replace(/[<>:"/\\|?*]/g, '_')
                .trim();

              if (sanitizedName && sanitizedName !== modName) {
                const newModPath = path.join(modsPath, sanitizedName);

                if (!fs.existsSync(newModPath)) {
                  try {
                    fs.renameSync(modPath, newModPath);

                    console.log(
                      `Mod renamed from ${modName} to ${sanitizedName}`,
                    );

                    resultingMods[i].modPath = newModPath;
                    resultingMods[i].modName = sanitizedName;
                  } catch (renameErr) {
                    console.warn(`Failed to rename mod: ${renameErr.message}`);
                  }
                }
              }
            }
          }
        }

        console.log('Mod installed to:', modPath);

        if (sharedStore.get('autoDisableNewMods')) {
          try {
            const modName = path.basename(modPath);
            const parentDir = path.dirname(modsPath);
            const disabledModsPath = path.join(parentDir, '{disabled_mod}');

            if (!fs.existsSync(disabledModsPath)) {
              fs.mkdirSync(disabledModsPath, { recursive: true });
            }

            const targetPath = path.join(disabledModsPath, modName);

            if (!fs.existsSync(targetPath)) {
              fs.renameSync(modPath, targetPath);

              console.log(
                `[AutoDisable] Moved ${modName} to disabled mods folder`,
              );

              resultingMods[i].modPath = targetPath;
            } else {
              console.warn(
                `[AutoDisable] Cannot move ${modName}, target already exists`,
              );
              await requestModWarning('duplicateDisabled', modName);
            }
          } catch (disableError) {
            console.error('[AutoDisable] Failed to disable mod:', disableError);
          }
        }
      }

      const installedMods = await Promise.all(
        resultingMods.map(async (mod) => {
          try {
            return {
              ...mod,
              textFiles: await this.findTextFiles(mod.modPath),
            };
          } catch (scanError) {
            console.warn(
              `[ModUtils] Failed to scan text files in ${mod.modPath}:`,
              scanError,
            );
            return { ...mod, textFiles: [] };
          }
        }),
      );

      return {
        success: true,
        resultingMods: installedMods,
      };
    } catch (error) {
      console.error('Error installing mod from path:', error);
      return { success: false, error: error.message };
    }
  }
}
