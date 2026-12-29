import { mkdir } from 'node:fs/promises';
import path_module from 'node:path';
import { CodesignError } from '@open-codesign/shared';
import { app, BrowserWindow, ipcMain, shell } from '../electron-runtime';
import { getLogPath } from '../logger';
import { resolveAllowedUserExternalUrl } from '../open-external';

export function registerShellIpc(): void {
  ipcMain.handle('codesign:open-log-folder', async () => {
    await shell.openPath(getLogPath());
  });

  ipcMain.handle('codesign:v1:open-templates-folder', async () => {
    const dir = path_module.join(app.getPath('userData'), 'templates');
    await mkdir(dir, { recursive: true });
    await shell.openPath(dir);
  });

  ipcMain.handle('codesign:v1:open-external', async (_e, url: unknown) => {
    if (typeof url !== 'string') {
      throw new CodesignError('codesign:v1:open-external requires a string url', 'IPC_BAD_INPUT');
    }
    const allowedUrl = resolveAllowedUserExternalUrl(url);
    if (allowedUrl === null) {
      throw new CodesignError('URL not allowed', 'IPC_BAD_INPUT');
    }
    await shell.openExternal(allowedUrl);
  });

  ipcMain.handle('codesign:v1:focus-window', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (win?.isMinimized()) win.restore();
    win?.show();
    win?.focus();
  });
}
