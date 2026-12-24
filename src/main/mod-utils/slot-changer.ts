import { promises as fsp } from 'node:fs';
import os from 'os';
import path from 'path';
import * as fse from 'fs-extra';
import { XMLParser } from 'fast-xml-parser';

import { PathData, PathDataEntry } from './mod-scanner';
import { ModFileOperations } from '../mod-file-operations';
import { ConfigGenerator } from './config-generator';
import { PATHS } from '../config';

const LEGACY_ID_FILE = '.fp-id';
const OWNER_FILE = '.fp-owner';

interface CustomData {
  cspName?: string;
  vsName?: string;
  boxingRing?: string;
  announcer?: string;
}

export type ConfigMode = 'merge' | 'regenerate';

const SLOT_PATTERN = /^c\d{2,3}$/;

interface SlotPathMapping {
  originalPath: string;
  tempPath: string;
  finalPath: string;
  type: 'file' | 'directory';
}

export class SlotChanger {
  private static normalizeRelativePath(relativePath: string): string {
    return relativePath.replace(/\\/g, '/');
  }

  private static buildFinalPath(
    normalizedPath: string,
    newSlot: string,
  ): string {
    let newNum = newSlot.replace('c', '');
    if (newNum.length === 1) newNum = '0' + newNum;

    return normalizedPath.replace(/###/g, newNum);
  }

  private static buildTempPath(
    originalPath: string,
    currentSlot: string,
  ): string {
    const tempPathParts = originalPath.split(/[/\\]/);
    const lastPart = tempPathParts[tempPathParts.length - 1];

    tempPathParts[tempPathParts.length - 1] =
      `.temp_${currentSlot}_${lastPart}`;

    return tempPathParts.join('/');
  }

  private static createSlotPathMapping(
    currentSlot: string,
    newSlot: string,
    pathEntry: PathDataEntry,
  ): SlotPathMapping | null {
    if (!pathEntry.normalized) {
      console.warn(
        '[changeSlots] Normalized path is null for original path:',
        pathEntry.original,
      );
      return null;
    }

    return {
      originalPath: this.normalizeRelativePath(pathEntry.original),
      tempPath: this.normalizeRelativePath(
        this.buildTempPath(pathEntry.original, currentSlot),
      ),
      finalPath: this.normalizeRelativePath(
        this.buildFinalPath(pathEntry.normalized, newSlot),
      ),
      type: pathEntry.type,
    };
  }

  private static findContainingDirectoryMapping(
    filePath: string,
    directoryMappings: SlotPathMapping[],
  ): SlotPathMapping | null {
    const normalizedFilePath = this.normalizeRelativePath(filePath);
    let bestMatch: SlotPathMapping | null = null;

    for (const mapping of directoryMappings) {
      if (mapping.type !== 'directory') {
        continue;
      }

      const directoryPrefix = `${mapping.originalPath}/`;

      if (!normalizedFilePath.startsWith(directoryPrefix)) {
        continue;
      }

      if (
        !bestMatch ||
        mapping.originalPath.length > bestMatch.originalPath.length
      ) {
        bestMatch = mapping;
      }
    }

    return bestMatch;
  }

  static async changeSlots(
    modPath: string,
    slotAssignments: Map<string, Map<string, string>>,
    pathData: PathData,
    slotCustomNames: Record<string, CustomData> = {},
    generateSupportFiles = true,
    configMode: ConfigMode = 'merge',
  ) {
    const changedPaths: string[] = [];
    const pendingConfigMappings = new Map<string, Map<string, string>>();
    const colorNums = new Map<number, number>();
    const prcxmlParams = new Map<number, Map<string, string>>();
    const msgNameEntries = new Map<string, string[]>();
    const touchedIndexes = new Set<number>();
    const touchedFighters = new Set<string>();
    let fighterIndexes: Map<string, number> | undefined;
    let handledSupportFiles = false;

    for (const fighterName of Object.keys(pathData)) {
      const isItem = fighterName.startsWith('item/');
      const messageName = this.getMessageName(fighterName);
      const defaultCustomNames = isItem
        ? {}
        : await this.getDefaultCustomNames(messageName);
      const fighterAssignments = slotAssignments.get(fighterName);

      if (!fighterAssignments) continue;

      const fighterNames: Record<string, CustomData> = {};
      if (!isItem && generateSupportFiles) {
        const existingNames = await this.readExistingCustomNames(
          modPath,
          fighterName,
          Array.from(fighterAssignments.keys()),
        );
        for (const [sourceSlot, targetSlot] of fighterAssignments) {
          if (existingNames[sourceSlot]) {
            fighterNames[targetSlot] = existingNames[sourceSlot];
          }
        }
      }
      Object.assign(fighterNames, slotCustomNames);

      const finalSlots = Array.from(fighterAssignments.values());

      const topLevelMappings: SlotPathMapping[] = [];
      const directoryMappings: SlotPathMapping[] = [];
      const seenTopLevelMappings = new Set<string>();
      const nestedFileRenameMappings: {
        currentPath: string;
        finalPath: string;
      }[] = [];
      const seenNestedFileRenameMappings = new Set<string>();

      Object.keys(pathData[fighterName]).forEach((currentSlot) => {
        const newSlot = fighterAssignments.get(currentSlot);
        const slotData = pathData[fighterName][currentSlot];

        if (!newSlot || !slotData) {
          return;
        }

        for (const pathEntry of Object.values(slotData.pathsToBeModified)) {
          const mapping = this.createSlotPathMapping(
            currentSlot,
            newSlot,
            pathEntry,
          );

          if (!mapping) {
            continue;
          }

          const mappingKey = `${mapping.type}:${mapping.originalPath}->${mapping.finalPath}`;
          if (seenTopLevelMappings.has(mappingKey)) {
            continue;
          }

          seenTopLevelMappings.add(mappingKey);
          topLevelMappings.push(mapping);

          if (mapping.type === 'directory') {
            directoryMappings.push(mapping);
          }
        }
      });

      for (const [currentSlot, slotData] of Object.entries(
        pathData[fighterName],
      )) {
        const newSlot = fighterAssignments.get(currentSlot);

        if (!newSlot || !slotData) {
          continue;
        }

        for (const fileEntry of Object.values(slotData.filesToBeModified)) {
          const mapping = this.createSlotPathMapping(
            currentSlot,
            newSlot,
            fileEntry,
          );

          if (!mapping) {
            continue;
          }

          const containingDirectory = this.findContainingDirectoryMapping(
            mapping.originalPath,
            directoryMappings,
          );

          if (!containingDirectory) {
            continue;
          }

          const currentPath = this.normalizeRelativePath(
            mapping.originalPath.replace(
              containingDirectory.originalPath,
              containingDirectory.finalPath,
            ),
          );

          if (currentPath === mapping.finalPath) {
            continue;
          }

          const mappingKey = `${currentPath}->${mapping.finalPath}`;
          if (seenNestedFileRenameMappings.has(mappingKey)) {
            continue;
          }

          seenNestedFileRenameMappings.add(mappingKey);
          nestedFileRenameMappings.push({
            currentPath,
            finalPath: mapping.finalPath,
          });
        }
      }

      for (const mapping of topLevelMappings) {
        try {
          await ModFileOperations.renameModFile(
            modPath,
            mapping.originalPath,
            mapping.tempPath,
          );
        } catch (error) {
          console.error(
            `Error moving file to temp ${mapping.originalPath}:`,
            error,
          );

          throw new Error(
            `Failed to move file to temp ${mapping.originalPath}: ${error.message}`,
          );
        }
      }

      for (const mapping of topLevelMappings) {
        try {
          await ModFileOperations.renameModFile(
            modPath,
            mapping.tempPath,
            mapping.finalPath,
          );

          changedPaths.push(mapping.finalPath);
        } catch (error) {
          console.error(
            `Error moving file from temp ${mapping.tempPath}:`,
            error,
          );
          throw new Error(
            `Failed to move file from temp ${mapping.tempPath}: ${error.message}`,
          );
        }
      }

      for (const mapping of nestedFileRenameMappings) {
        try {
          await ModFileOperations.renameModFile(
            modPath,
            mapping.currentPath,
            mapping.finalPath,
          );

          changedPaths.push(mapping.finalPath);
        } catch (error) {
          console.error(
            `Error renaming nested file ${mapping.currentPath}:`,
            error,
          );
          throw new Error(
            `Failed to rename nested file ${mapping.currentPath}: ${error.message}`,
          );
        }
      }

      // Item slots have no fighter config, names, or internal-file renames.
      if (isItem) {
        continue;
      }

      if (!generateSupportFiles) {
        continue;
      }

      handledSupportFiles = true;

      const numberedSlots = finalSlots.filter((slot) =>
        SLOT_PATTERN.test(slot),
      );
      const maxSlotNum = Math.max(
        -1,
        ...numberedSlots.map((slot) => parseInt(slot.replace('c', ''))),
      );

      touchedFighters.add(messageName);

      try {
        fighterIndexes ??= await this.readFighterIndexes();

        const fighterIndex = fighterIndexes.get(
          this.getPrcxmlName(fighterName),
        );

        if (fighterIndex === undefined) {
          throw new Error(
            `Fighter name "${fighterName}" not found in names.data`,
          );
        }

        touchedIndexes.add(fighterIndex);
        for (const groupName of this.getPrcxmlGroup(fighterName)) {
          const groupIndex = fighterIndexes.get(groupName);
          if (groupIndex === undefined) continue;

          touchedIndexes.add(groupIndex);
          if (maxSlotNum > 7) {
            colorNums.set(
              groupIndex,
              Math.max(colorNums.get(groupIndex) ?? 0, maxSlotNum + 1),
            );
          }
        }

        for (const slot of numberedSlots) {
          const slotNum = parseInt(slot.replace('c', ''));
          const customAnnouncer = fighterNames[slot]?.announcer || '';
          const hasCustomName = this.hasCustomName(fighterNames[slot]);

          if (slotNum <= 7 && !hasCustomName) continue;

          const nxyIndex = hasCustomName ? slotNum + 8 : 0;
          const params = prcxmlParams.get(fighterIndex) || new Map();

          params.set(
            `n${String(slotNum).padStart(2, '0')}_index`,
            `<byte hash="n${String(slotNum).padStart(2, '0')}_index">${nxyIndex}</byte>`,
          );

          if (customAnnouncer) {
            const label = `characall_label_c${String(nxyIndex).padStart(2, '0')}`;
            params.set(
              label,
              `<hash40 hash="${label}">${customAnnouncer}</hash40>`,
            );
          }

          prcxmlParams.set(fighterIndex, params);
        }
      } catch (error) {
        console.error('Error editing ui_chara_db.prcxml:', error);
        throw new Error(`Error editing ui_chara_db.prcxml: ${error.message}`);
      }

      for (const slot of numberedSlots) {
        msgNameEntries.set(
          `${messageName}_${slot}`,
          SlotChanger.buildMsgNameEntries(
            messageName,
            [slot],
            fighterNames,
            defaultCustomNames,
          ),
        );
      }

      // UI assets can use a shared character id whose gameplay data is split
      // across multiple vanilla fighter roots (ice_climber => popo + nana).
      if (fighterName) {
        await ConfigGenerator.init();
        const vanillaFighters =
          ConfigGenerator.resolveVanillaFighters(fighterName);

        for (const vanillaFighter of vanillaFighters) {
          const mappings =
            pendingConfigMappings.get(vanillaFighter) ||
            new Map<string, string>();
          for (const [sourceSlot, targetSlot] of fighterAssignments) {
            mappings.set(sourceSlot, targetSlot);
          }
          pendingConfigMappings.set(vanillaFighter, mappings);
        }
      }
    }

    if (handledSupportFiles) {
      await this.writeUiCharaDb(
        modPath,
        touchedIndexes,
        colorNums,
        prcxmlParams,
      );
      await this.writeMsgName(
        modPath,
        touchedFighters,
        Array.from(msgNameEntries.values()).flat(),
      );
    }

    let hasGeneratedConfig = false;
    for (const [fighterName, assignments] of pendingConfigMappings) {
      const jsonCreator = new ConfigGenerator(modPath, fighterName);
      await jsonCreator.generateReslotConfig(
        Array.from(assignments)
          .filter(
            ([sourceSlot, targetSlot]) =>
              SLOT_PATTERN.test(sourceSlot) && SLOT_PATTERN.test(targetSlot),
          )
          .map(([sourceSlot, targetSlot]) => ({
            sourceSlot,
            targetSlot,
            shareSlot: ConfigGenerator.getDefaultShareSlot(
              fighterName,
              sourceSlot,
            ),
          })),
        hasGeneratedConfig || configMode === 'merge',
        Array.from(assignments)
          .filter(([sourceSlot, targetSlot]) => sourceSlot !== targetSlot)
          .map(([sourceSlot]) => sourceSlot),
      );
      hasGeneratedConfig = true;
    }

    return changedPaths.length;
  }

  private static readonly PRCXML_GROUPS = [
    ['ptrainer', 'pzenigame', 'pfushigisou', 'plizardon'],
    ['element', 'flame_first', 'light_first', 'flame_only', 'light_only'],
    ['koopa', 'koopag'],
  ];

  private static readonly PRCXML_ALIASES: Record<string, string> = {
    popo: 'ice_climber',
    nana: 'ice_climber',
    eflame: 'flame_first',
    elight: 'light_first',
  };

  private static getPrcxmlName(fighterName: string): string {
    return this.PRCXML_ALIASES[fighterName] || fighterName;
  }

  private static readonly MESSAGE_NAMES: Record<string, string> = {
    flame_first: 'eflame_first',
    light_first: 'elight_first',
    flame_only: 'eflame_only',
    light_only: 'elight_only',
  };

  private static getMessageName(fighterName: string): string {
    const name = this.getPrcxmlName(fighterName);
    return this.MESSAGE_NAMES[name] || name;
  }

  static getPrcxmlGroup(fighterName: string): string[] {
    const name = this.getPrcxmlName(fighterName);
    return this.PRCXML_GROUPS.find((group) => group.includes(name)) || [name];
  }

  static async readFighterIndexes(): Promise<Map<string, number>> {
    const namesData = await ModFileOperations.readModFile(
      path.join(PATHS.dataDir(), 'names.data'),
    );
    const indexes = new Map<string, number>();

    for (const line of namesData.split(/\r?\n/)) {
      const parts = line.split(',').map((part) => part.trim());
      if (parts.length >= 3) {
        indexes.set(parts[0].toLowerCase(), parseInt(parts[2]));
      }
    }

    return indexes;
  }

  private static hasCustomName(names?: CustomData): boolean {
    return Boolean(
      names?.cspName || names?.vsName || names?.boxingRing || names?.announcer,
    );
  }

  private static async readModFileIfExists(
    filePath: string,
  ): Promise<string | null> {
    if (!(await ModFileOperations.fileExists(filePath))) return null;
    return (await ModFileOperations.readModFile(filePath))
      .replace(/^﻿/, '')
      .replace(/encoding="utf-16"/i, 'encoding="utf-16"');
  }

  private static async writeOrDeleteModFile(
    modPath: string,
    relativePath: string,
    content: string | null,
  ) {
    if (content === null) {
      if (await ModFileOperations.fileExists(`${modPath}/${relativePath}`)) {
        await ModFileOperations.deleteModFile(modPath, relativePath);
      }
      return;
    }

    const outputDir = path.dirname(`${modPath}/${relativePath}`);
    if (!(await ModFileOperations.fileExists(outputDir))) {
      await ModFileOperations.createDirectory(outputDir);
    }
    await ModFileOperations.writeModFile(`${modPath}/${relativePath}`, content);
  }

  private static async writeUiCharaDb(
    modPath: string,
    touchedIndexes: Set<number>,
    colorNums: Map<number, number>,
    prcxmlParams: Map<number, Map<string, string>>,
  ) {
    const relativePath = 'ui/param/database/ui_chara_db.prcxml';
    const entryPattern = (index: number) =>
      new RegExp(
        `<struct index="${index}">[\\s\\S]*?</struct>|<hash40 index="${index}">\\s*dummy\\s*</hash40>`,
      );
    const template = await ModFileOperations.readModFile(
      path.join(PATHS.dataDir(), 'ui_chara_db.prcxml'),
    );
    const existing = await this.readModFileIfExists(
      `${modPath}/${relativePath}`,
    );
    let content =
      existing &&
      [...touchedIndexes].every((index) => entryPattern(index).test(existing))
        ? existing
        : template;

    for (const index of touchedIndexes) {
      const colorNum = colorNums.get(index);
      const keptParams = (
        content.match(
          new RegExp(`<struct index="${index}">([\\s\\S]*?)</struct>`),
        )?.[1] ?? ''
      )
        .replace(
          /<byte hash="(?:color_num|n\d+_index)">[^<]*<\/byte>|<hash40 hash="characall_label_c(?:0?[89]|[1-9]\d+)">[^<]*<\/hash40>/g,
          '',
        )
        .trim();
      const structParams = [
        ...(keptParams ? [keptParams] : []),
        ...(colorNum ? [`<byte hash="color_num">${colorNum}</byte>`] : []),
        ...(prcxmlParams.get(index)?.values() || []),
      ];

      content = content.replace(
        entryPattern(index),
        structParams.length > 0
          ? `<struct index="${index}">${structParams.join('')}</struct>`
          : `<hash40 index="${index}">dummy</hash40>`,
      );
    }

    content = content.replace(
      /^(\s*<\?xml[^>]*\bencoding=)(["'])utf-16\2/i,
      '$1$2utf-8$2',
    );

    await this.writeOrDeleteModFile(
      modPath,
      relativePath,
      /<struct index=/.test(content) ? content : null,
    );
  }

  private static async writeMsgName(
    modPath: string,
    touchedFighters: Set<string>,
    xmlEntries: string[],
  ) {
    const relativePath = 'ui/message/msg_name.xmsbt';
    const existing = await this.readModFileIfExists(
      `${modPath}/${relativePath}`,
    );
    let content =
      existing?.includes('</xmsbt>') === true
        ? existing
        : '<?xml version="1.0" encoding="utf-8"?>\n<xmsbt>\n</xmsbt>';

    for (const fighterName of touchedFighters) {
      content = content.replace(
        new RegExp(
          `\\s*<entry label="nam_(?:chr[012]|stage_name)_(?:0?[89]|[1-9]\\d+)_${fighterName}">[\\s\\S]*?</entry>`,
          'g',
        ),
        '',
      );
    }

    if (xmlEntries.length > 0) {
      content = content.replace(
        '</xmsbt>',
        `${xmlEntries.join('\n')}\n</xmsbt>`,
      );
    }

    await this.writeOrDeleteModFile(
      modPath,
      relativePath,
      /<entry\b/.test(content) ? content : null,
    );
  }

  static getBackupPath(modPath: string): string {
    return path.join(PATHS.slotBackupsDir(), path.basename(modPath));
  }

  private static readText(filePath: string): string | null {
    try {
      return fse.readFileSync(filePath, 'utf8').trim();
    } catch {
      return null;
    }
  }

  private static readModId(modPath: string): string | null {
    try {
      return String(fse.statSync(modPath).birthtimeMs);
    } catch {
      return null;
    }
  }

  private static async migrateLegacyId(modPath: string, backupPath: string) {
    const legacyBackupId = this.readText(path.join(backupPath, LEGACY_ID_FILE));
    const legacyModId = this.readText(path.join(modPath, LEGACY_ID_FILE));
    const modId = this.readModId(modPath);
    if (!modId) return;
    if (legacyBackupId && legacyBackupId === legacyModId) {
      await fse.writeFile(path.join(backupPath, OWNER_FILE), modId, 'utf8');
    }
    if (legacyBackupId) await fse.remove(path.join(backupPath, LEGACY_ID_FILE));
    await fse.remove(path.join(modPath, LEGACY_ID_FILE));
  }

  static async backupBelongsTo(
    modPath: string,
    modId = this.readModId(modPath),
  ) {
    const backupPath = this.getBackupPath(modPath);
    if (!(await fse.pathExists(backupPath))) {
      await fse.remove(path.join(modPath, LEGACY_ID_FILE));
      return false;
    }
    await this.migrateLegacyId(modPath, backupPath);
    return (
      !!modId && this.readText(path.join(backupPath, OWNER_FILE)) === modId
    );
  }

  static async backupMod(modPath: string) {
    if (await this.backupBelongsTo(modPath)) return;

    const backupPath = this.getBackupPath(modPath);
    const pendingPath = `${backupPath}.fp-pending`;
    await fse.remove(pendingPath);
    await fse.copy(modPath, pendingPath);
    await fse.writeFile(
      path.join(pendingPath, OWNER_FILE),
      this.readModId(modPath) ?? '',
      'utf8',
    );
    await fse.remove(backupPath);
    await fse.move(pendingPath, backupPath);
  }

  static async hasBackup(modPath: string): Promise<boolean> {
    return this.backupBelongsTo(modPath);
  }

  static async deleteBackup(modPath: string) {
    await fse.remove(this.getBackupPath(modPath));
  }

  static async renameBackup(oldModPath: string, newModPath: string) {
    const oldBackupPath = this.getBackupPath(oldModPath);
    if (await fse.pathExists(oldBackupPath)) {
      await this.migrateLegacyId(newModPath, oldBackupPath);
    }
    const modId = this.readModId(newModPath);
    if (!(await this.backupBelongsTo(oldModPath, modId))) return;
    if (await fse.pathExists(this.getBackupPath(newModPath))) return;
    await fse.move(
      this.getBackupPath(oldModPath),
      this.getBackupPath(newModPath),
    );
  }

  static async restoreBackup(modPath: string) {
    const backupPath = this.getBackupPath(modPath);

    if (!(await this.backupBelongsTo(modPath))) {
      throw new Error('No slot change backup found for this mod');
    }

    const restorePath = `${modPath}.fp-restore`;
    await fse.remove(restorePath);
    await fse.copy(backupPath, restorePath);
    await fse.remove(path.join(restorePath, OWNER_FILE));
    await fse.remove(modPath);
    await fse.move(restorePath, modPath);
    await fse.remove(backupPath);
  }

  static async removeSlots(
    modPath: string,
    deletedSlots: Map<string, Set<string>>,
    pathData: PathData,
  ) {
    let deletedPaths = 0;

    for (const [fighterName, slots] of deletedSlots) {
      const fighterData = pathData[fighterName];

      for (const slot of slots) {
        if (!fighterData || !fighterData[slot]) continue;

        for (const { original } of Object.values(
          fighterData[slot].pathsToBeModified,
        )) {
          await ModFileOperations.deleteModFile(modPath, original);
          deletedPaths++;
        }
      }
    }

    return deletedPaths;
  }

  static async applySlotChanges(
    modPath: string,
    pathData: PathData,
    slotAssignments: Map<string, Map<string, string>>,
    deletedSlots: Map<string, Set<string>>,
    configMode?: ConfigMode,
  ) {
    await this.removeSlots(modPath, deletedSlots, pathData);

    for (const [fighterName, slots] of deletedSlots) {
      for (const slot of slots) {
        slotAssignments.get(fighterName)?.delete(slot);
      }
    }

    await this.changeSlots(
      modPath,
      slotAssignments,
      pathData,
      {},
      true,
      configMode,
    );
  }

  static async previewRegeneratedConfig(
    modPath: string,
    pathData: PathData,
    slotAssignments: Map<string, Map<string, string>>,
    deletedSlots: Map<string, Set<string>>,
  ): Promise<string> {
    const previewPath = await fse.mkdtemp(
      path.join(os.tmpdir(), 'mosaic-config-preview-'),
    );

    try {
      const entries = await fsp.readdir(modPath, {
        recursive: true,
        withFileTypes: true,
      });
      for (const entry of entries) {
        const target = path.join(
          previewPath,
          path.relative(modPath, path.join(entry.parentPath, entry.name)),
        );
        if (entry.isDirectory()) await fse.ensureDir(target);
        else await fse.outputFile(target, '');
      }

      const configPath = path.join(previewPath, 'config.json');
      await fse.copy(path.join(modPath, 'config.json'), configPath);
      await this.applySlotChanges(
        previewPath,
        pathData,
        slotAssignments,
        deletedSlots,
        'regenerate',
      );
      return await ModFileOperations.readModFile(configPath);
    } finally {
      await fse.remove(previewPath);
    }
  }

  static buildMsgNameEntries(
    fighterName: string,
    slots: string[],
    slotCustomNames: Record<string, CustomData>,
    defaultCustomNames: CustomData,
  ): string[] {
    const xmlEntries: string[] = [];

    for (const slot of slots) {
      const slotNum = parseInt(slot.replace('c', ''));

      const custom = slotCustomNames[slot];

      if (!this.hasCustomName(custom)) {
        continue;
      }

      const names = {
        cspName: custom.cspName || defaultCustomNames?.cspName,
        vsName:
          custom.vsName ||
          custom.cspName?.toUpperCase() ||
          defaultCustomNames?.vsName,
        boxingRing: custom.boxingRing || defaultCustomNames?.boxingRing,
      };

      // Calculate the label index to match ui_chara_db.prcxml nXY_index value
      // This should always be slot number + 8 (same as nxyIndex in ui_chara_db.prcxml)
      const labelIndex = String(slotNum + 8).padStart(2, '0');

      const cspName = names.cspName || '';
      const vsName = names.vsName || (cspName ? cspName.toUpperCase() : '');
      const boxingRingName = names.boxingRing || '';

      xmlEntries.push(
        `\t<entry label="nam_chr0_${labelIndex}_${fighterName}">`,
      );
      xmlEntries.push(`\t\t<text>${this.escapeXml(cspName)}</text>`);
      xmlEntries.push(`\t</entry>`);

      xmlEntries.push(
        `\t<entry label="nam_chr1_${labelIndex}_${fighterName}">`,
      );
      xmlEntries.push(`\t\t<text>${this.escapeXml(cspName)}</text>`);
      xmlEntries.push(`\t</entry>`);

      xmlEntries.push(
        `\t<entry label="nam_chr2_${labelIndex}_${fighterName}">`,
      );
      xmlEntries.push(`\t\t<text>${this.escapeXml(vsName)}</text>`);
      xmlEntries.push(`\t</entry>`);

      xmlEntries.push(
        `\t<entry label="nam_stage_name_${labelIndex}_${fighterName}">`,
      );
      xmlEntries.push(`\t\t<text>${this.escapeXml(boxingRingName)}</text>`);
      xmlEntries.push(`\t</entry>`);
    }

    return xmlEntries;
  }

  static escapeXml(str) {
    if (!str) return '';

    return str
      .replace(/\\n/g, '\n') // Convert \n escape sequences to actual newlines
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  static async readExistingCustomNames(
    modPath: string,
    fighterName: string,
    slots: string[],
  ): Promise<Record<string, CustomData>> {
    const parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      textNodeName: '#text',
      parseAttributeValue: true,
      trimValues: true,
    });
    const asArray = (value: unknown): any[] =>
      value === undefined ? [] : Array.isArray(value) ? value : [value];
    const parseModFile = async (relativePath: string) => {
      try {
        const content = await this.readModFileIfExists(
          `${modPath}/${relativePath}`,
        );
        return content === null ? null : parser.parse(content);
      } catch (error) {
        console.error(`[readExistingCustomNames] ${relativePath}:`, error);
        return null;
      }
    };

    const messageName = this.getMessageName(fighterName);
    const fighterIndex = (await this.readFighterIndexes()).get(
      this.getPrcxmlName(fighterName),
    );
    const prcxml = await parseModFile('ui/param/database/ui_chara_db.prcxml');
    const fighterStruct = asArray(prcxml?.struct?.list?.struct).find(
      (struct) => struct?.['@_index'] === fighterIndex,
    );
    const prcValue = (tag: string, hash: string) =>
      asArray(fighterStruct?.[tag]).find(
        (entry) => entry?.['@_hash'] === hash,
      )?.['#text'];

    const msgName = await parseModFile('ui/message/msg_name.xmsbt');
    const entries = asArray(msgName?.xmsbt?.entry);
    const msgText = (kind: string, labelIndex: number) => {
      for (const index of [String(labelIndex).padStart(2, '0'), labelIndex]) {
        const entry = entries.find(
          (e) => e?.['@_label'] === `nam_${kind}_${index}_${messageName}`,
        );
        if (entry?.text !== undefined && entry.text !== '') {
          return String(entry.text).replace(/\n/g, '\\n');
        }
      }
      return '';
    };

    const customNames: Record<string, CustomData> = {};
    for (const slot of slots) {
      if (!SLOT_PATTERN.test(slot)) continue;

      const slotNum = parseInt(slot.slice(1));
      const padded = String(slotNum).padStart(2, '0');
      const nxyIndex =
        prcValue('byte', `n${padded}_index`) ??
        prcValue('byte', `n${slotNum}_index`);
      const labelIndex =
        nxyIndex !== undefined ? Number(nxyIndex) : slotNum + 8;
      if (!(labelIndex >= 8)) continue;

      const names: CustomData = {
        cspName: msgText('chr1', labelIndex),
        vsName: msgText('chr2', labelIndex),
        boxingRing: msgText('stage_name', labelIndex),
        announcer: String(
          prcValue(
            'hash40',
            `characall_label_c${String(labelIndex).padStart(2, '0')}`,
          ) ?? '',
        ),
      };

      if (this.hasCustomName(names)) {
        customNames[slot] = names;
      }
    }

    return customNames;
  }

  static async getDefaultCustomNames(
    fighterNameInternal: string,
  ): Promise<CustomData> {
    try {
      const messagesPath = path.join(PATHS.dataDir(), 'messages.data');

      if (!(await ModFileOperations.fileExists(messagesPath))) {
        console.warn('messages.data file not found');
        return {};
      }

      const xmlContent = await ModFileOperations.readModFile(messagesPath);
      const parser = new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: '@_',
        textNodeName: '#text',
        parseAttributeValue: true,
        trimValues: true,
      });

      try {
        const xmlData = parser.parse(xmlContent);

        const cspLabel = `nam_chr1_08_${fighterNameInternal}`;
        const vsLabel = `nam_chr2_08_${fighterNameInternal}`;
        const boxingRingLabel = `nam_stage_name_08_${fighterNameInternal}`;

        const entries = xmlData?.xmsbt?.entry || [];
        const entryArray = Array.isArray(entries) ? entries : [entries];

        const cspEntry = entryArray.find((e) => e?.['@_label'] === cspLabel);
        const vsEntry = entryArray.find((e) => e?.['@_label'] === vsLabel);
        const boxingRingEntry = entryArray.find(
          (e) => e?.['@_label'] === boxingRingLabel,
        );

        return {
          cspName: cspEntry?.text || '',
          vsName: vsEntry?.text || '',
          boxingRing: boxingRingEntry?.text?.replace(/\n/g, ' ') || '',
          announcer: 'vc_narration_characall',
        };
      } catch (parseError) {
        console.error('Error parsing messages.data XML:', parseError);
        return {};
      }
    } catch (error) {
      console.error('Error reading messages.data:', error);
      return {};
    }
  }
}
