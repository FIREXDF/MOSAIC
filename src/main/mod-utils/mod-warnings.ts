import { BrowserWindow } from 'electron';
import type { ArchiveItemKind } from './archive-layout';
import type { ModInfo } from './index';

export type ModWarningKind = 'replace' | 'duplicateDisabled';

export interface ModWarningRequest {
  requestId: string;
  kind: ModWarningKind;
  modName: string;
}

const pendingWarnings = new Map<string, (accepted: boolean) => void>();
let warningWindow: BrowserWindow | null = null;
let nextRequestId = 0;

export function setModWarningWindow(window: BrowserWindow) {
  warningWindow = window;
  window.on('closed', () => {
    warningWindow = null;
    for (const resolve of pendingWarnings.values()) resolve(false);
    pendingWarnings.clear();
    for (const resolve of pendingArchiveChoices.values()) resolve(null);
    pendingArchiveChoices.clear();
  });
}

export function requestModWarning(
  kind: ModWarningKind,
  modName: string,
): Promise<boolean> {
  const window = warningWindow;
  if (!window || window.isDestroyed()) {
    return Promise.resolve(false);
  }

  const requestId = String(++nextRequestId);
  const request: ModWarningRequest = { requestId, kind, modName };

  return new Promise((resolve) => {
    pendingWarnings.set(requestId, resolve);
    window.webContents.send('mod-warning-request', request);
  });
}

export function resolveModWarning(requestId: string, accepted: boolean) {
  pendingWarnings.get(requestId)?.(accepted);
  pendingWarnings.delete(requestId);
}

export interface ArchiveChoiceRequest {
  requestId: string;
  archiveName: string;
  items: {
    id: string;
    kind: ArchiveItemKind;
    name: string;
    group: string[];
    options: string[];
    preview?: string;
    info?: ModInfo;
  }[];
  ignoredFiles: string[];
  unplaced: string[];
}

export type ArchiveChoice = { id: string; option: number }[] | null;

const pendingArchiveChoices = new Map<
  string,
  (choice: ArchiveChoice) => void
>();

export function requestArchiveChoice(
  request: Omit<ArchiveChoiceRequest, 'requestId'>,
): Promise<ArchiveChoice> | null {
  const window = warningWindow;
  if (!window || window.isDestroyed()) return null;

  const requestId = String(++nextRequestId);
  return new Promise((resolve) => {
    pendingArchiveChoices.set(requestId, resolve);
    window.webContents.send('mod-archive-choice-request', {
      ...request,
      requestId,
    });
  });
}

export function resolveArchiveChoice(requestId: string, choice: ArchiveChoice) {
  pendingArchiveChoices.get(requestId)?.(choice);
  pendingArchiveChoices.delete(requestId);
}
