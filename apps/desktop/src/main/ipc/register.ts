import type { BrowserWindow as ElectronBrowserWindow } from 'electron';
import { shutdownHeadlessBrowserPool } from '../headless-browser-pool';
import { shutdownNetworkDispatcher } from '../network-dispatcher';
import { shutdownAllProcesses } from '../process-registry';
import type { Database } from '../snapshots-db';
import { registerGenerateIpc } from './generate';
import { registerPickerIpc } from './picker';
import { registerShellIpc } from './shell';

/**
 * Aggregates per-domain IPC registrations and returns a teardown closure.
 * `before-quit` calls the teardown to abort in-flight generations, stop
 * any spawned helpers tracked by `process-registry`, and close any warm
 * headless browser instance owned by the preview/done pool.
 */
export function registerIpcHandlers(
  db: Database | null,
  getMainWindow: () => ElectronBrowserWindow | null,
): () => void {
  registerPickerIpc(getMainWindow);
  registerShellIpc();
  const teardownGenerate = registerGenerateIpc({ db, getMainWindow });

  return () => {
    teardownGenerate();
    shutdownAllProcesses();
    void shutdownHeadlessBrowserPool();
    void shutdownNetworkDispatcher();
  };
}
