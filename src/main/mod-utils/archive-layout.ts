import * as fs from 'fs';
import * as path from 'path';

export const GAME_DIRECTORY_NAMES = new Set([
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

const SD_ROOT_DIRECTORY_NAMES = new Set(['atmosphere', 'switch']);
const GENERIC_FOLDER_NAMES = new Set(['mods', 'ultimate', 'romfs', 'sdcard']);

export type ArchiveItemKind = 'mod' | 'unknown' | 'ultimate' | 'sd';

export interface ArchiveItem {
  id: string;
  kind: ArchiveItemKind;
  name: string;
  group: string[];
  path: string;
  extraFiles: string[];
  options: { name: string; path: string }[];
}

export interface ArchiveLayout {
  items: ArchiveItem[];
  ignoredFiles: string[];
  unplaced: string[];
}

export function isArchiveMetadataName(name: string): boolean {
  return name === '__MACOSX' || name === '.DS_Store' || name.startsWith('._');
}

function listDir(dir: string) {
  const dirs: string[] = [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (isArchiveMetadataName(entry.name)) continue;
    if (entry.isDirectory()) dirs.push(entry.name);
    else if (entry.isFile()) files.push(entry.name);
  }
  return { dirs, files };
}

function isGameDir(dirs: string[], files: string[]) {
  return (
    files.some((f) =>
      ['config.json', 'plugin.nro'].includes(f.toLowerCase()),
    ) || dirs.some((d) => GAME_DIRECTORY_NAMES.has(d.toLowerCase()))
  );
}

function isDocFile(name: string) {
  return (
    /\.(txt|md)$/i.test(name) ||
    name.toLowerCase() === 'info.toml' ||
    /^preview\.(webp|jpe?g|png)$/i.test(name)
  );
}

function unwrapToGameDir(dir: string): string | null {
  let current = dir;
  for (;;) {
    const { dirs, files } = listDir(current);
    if (isGameDir(dirs, files)) return current;
    if (dirs.length !== 1) return null;
    current = path.join(current, dirs[0]);
  }
}

function containsGameDir(dir: string): boolean {
  const { dirs, files } = listDir(dir);
  return (
    isGameDir(dirs, files) ||
    dirs.some((d) => containsGameDir(path.join(dir, d)))
  );
}

export function analyzeArchive(
  root: string,
  fallbackName: string,
): ArchiveLayout {
  const layout: ArchiveLayout = { items: [], ignoredFiles: [], unplaced: [] };
  const relative = (p: string) => path.relative(root, p).replace(/\\/g, '/');
  const push = (
    item: Omit<ArchiveItem, 'id' | 'extraFiles' | 'options'> &
      Partial<ArchiveItem>,
  ) =>
    layout.items.push({
      extraFiles: [],
      options: [],
      ...item,
      id: String(layout.items.length),
    });

  const keepDocs = (dir: string | null, files: string[], keep: string[]) => {
    for (const file of files) {
      const full = dir ? path.join(dir, file) : file;
      if (isDocFile(path.basename(full))) keep.push(full);
      else layout.ignoredFiles.push(relative(full));
    }
  };

  const analyzeChildren = (
    parent: string,
    children: string[],
    group: string[],
    docs: string[],
    fallback: string,
  ) => {
    for (const child of children) {
      const childPath = path.join(parent, child);
      if (containsGameDir(childPath)) {
        analyzeFolder(childPath, child, group, docs, fallback, false);
      } else {
        push({
          kind: 'unknown',
          name: child,
          group,
          path: childPath,
          extraFiles: docs,
        });
      }
    }
  };

  const analyzeFolder = (
    dir: string,
    name: string | null,
    group: string[],
    inherited: string[],
    fallback: string,
    isRoot: boolean,
  ) => {
    let current = dir;
    const carried = [...inherited];

    for (;;) {
      const { dirs, files } = listDir(current);

      if (isGameDir(dirs, files)) {
        const options = dirs
          .filter((d) => !GAME_DIRECTORY_NAMES.has(d.toLowerCase()))
          .map((d) => ({
            name: d,
            path: unwrapToGameDir(path.join(current, d)),
          }))
          .filter((o): o is { name: string; path: string } => o.path !== null);
        push({
          kind: 'mod',
          name: name ?? fallback,
          group,
          path: current,
          extraFiles: carried,
          options,
        });
        return;
      }

      const ultimateName = dirs.find(
        (d) =>
          d.toLowerCase() === 'ultimate' &&
          listDir(path.join(current, d)).dirs.some(
            (sub) => sub.toLowerCase() === 'mods',
          ),
      );
      const modsName = dirs.find((d) => d.toLowerCase() === 'mods');
      const sdNames = dirs.filter((d) =>
        SD_ROOT_DIRECTORY_NAMES.has(d.toLowerCase()),
      );

      if (ultimateName || modsName || (isRoot && sdNames.length)) {
        const docs: string[] = [];
        keepDocs(null, carried, docs);
        keepDocs(current, files, docs);
        const packageGroup = name === null ? group : [...group, name];
        const packageName = name ?? fallback;

        if (ultimateName) {
          const ultimateDir = path.join(current, ultimateName);
          const ultimate = listDir(ultimateDir);
          keepDocs(ultimateDir, ultimate.files, docs);
          for (const d of ultimate.dirs) {
            const lower = d.toLowerCase();
            if (lower === 'arcropolis') continue;
            if (lower === 'mods') {
              analyzeFolder(
                path.join(ultimateDir, d),
                null,
                packageGroup,
                docs,
                packageName,
                false,
              );
            } else {
              push({
                kind: 'ultimate',
                name: d,
                group: packageGroup,
                path: path.join(ultimateDir, d),
              });
            }
          }
        } else if (modsName) {
          analyzeFolder(
            path.join(current, modsName),
            null,
            packageGroup,
            docs,
            packageName,
            false,
          );
        }

        for (const d of sdNames) {
          push({
            kind: 'sd',
            name: d,
            group: packageGroup,
            path: path.join(current, d),
          });
        }

        const rest = dirs.filter(
          (d) =>
            d !== ultimateName &&
            d !== modsName &&
            !sdNames.includes(d) &&
            !(modsName && !ultimateName && d.toLowerCase() === 'arcropolis'),
        );
        analyzeChildren(current, rest, packageGroup, docs, fallback);
        return;
      }

      const hasMods = dirs.some((d) => containsGameDir(path.join(current, d)));
      if (!hasMods) {
        if (dirs.length > 0 || files.length > 0) {
          push({
            kind: 'unknown',
            name: name ?? fallback,
            group,
            path: current,
            extraFiles: carried,
          });
        }
        return;
      }

      if (dirs.length === 1) {
        carried.push(...files.map((f) => path.join(current, f)));
        if (name === null && !GENERIC_FOLDER_NAMES.has(dirs[0].toLowerCase())) {
          name = dirs[0];
        }
        current = path.join(current, dirs[0]);
        continue;
      }

      const docs: string[] = [];
      keepDocs(null, carried, docs);
      keepDocs(current, files, docs);
      analyzeChildren(
        current,
        dirs,
        name === null ? group : [...group, name],
        docs,
        fallback,
      );
      return;
    }
  };

  analyzeFolder(root, null, [], [], fallbackName, true);
  return layout;
}
