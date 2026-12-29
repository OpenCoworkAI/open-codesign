import { stat } from 'node:fs/promises';
import { basename } from 'node:path';
import type { BrowserWindow as ElectronBrowserWindow } from 'electron';
import { dialog, ipcMain } from '../electron-runtime';

export function registerPickerIpc(getMainWindow: () => ElectronBrowserWindow | null): void {
  ipcMain.handle('codesign:pick-input-files', async () => {
    const win = getMainWindow();
    const result = win
      ? await dialog.showOpenDialog(win, {
          properties: ['openFile', 'multiSelections'],
        })
      : await dialog.showOpenDialog({
          properties: ['openFile', 'multiSelections'],
        });
    if (result.canceled || result.filePaths.length === 0) return [];
    return Promise.all(
      result.filePaths.map(async (path) => {
        try {
          const info = await stat(path);
          return { path, name: basename(path), size: info.size };
        } catch {
          return { path, name: basename(path), size: 0 };
        }
      }),
    );
  });
}
