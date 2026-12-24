import { beforeEach, describe, expect, it, vi } from 'vitest';

const { handlers, openExternal, openPath, getPath } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  openExternal: vi.fn<(url: string) => Promise<void>>(),
  openPath: vi.fn<(target: string) => Promise<string>>(),
  getPath: vi.fn<(name: string) => string>(() => '/tmp/codesign-test'),
}));

vi.mock('../electron-runtime', () => ({
  app: { getPath },
  BrowserWindow: { fromWebContents: vi.fn(() => null) },
  ipcMain: {
    handle: (channel: string, listener: (event: unknown, ...args: unknown[]) => unknown) => {
      handlers.set(channel, listener);
    },
  },
  shell: { openExternal, openPath },
}));

import { registerShellIpc } from './shell';

describe('registerShellIpc codesign:v1:open-external', () => {
  beforeEach(() => {
    handlers.clear();
    openExternal.mockReset().mockResolvedValue(undefined);
    openPath.mockReset().mockResolvedValue('');
    registerShellIpc();
  });

  function invokeOpenExternal(url: unknown): Promise<unknown> {
    const handler = handlers.get('codesign:v1:open-external');
    if (!handler) throw new Error('codesign:v1:open-external handler was not registered');
    return Promise.resolve(handler({}, url));
  }

  it('opens validated public http and https URLs with canonicalized href', async () => {
    await invokeOpenExternal('  https://example.org/docs?q=1  ');
    await invokeOpenExternal('http://example.org/guide');

    expect(openExternal).toHaveBeenNthCalledWith(1, 'https://example.org/docs?q=1');
    expect(openExternal).toHaveBeenNthCalledWith(2, 'http://example.org/guide');
  });

  it('continues opening explicit loopback preview URLs', async () => {
    await invokeOpenExternal('http://localhost:5173/preview');

    expect(openExternal).toHaveBeenCalledWith('http://localhost:5173/preview');
  });

  it.each([
    123,
    null,
    '',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<script>alert(1)</script>',
    'http://169.254.169.254/latest/meta-data/',
    'http://192.168.1.1/admin',
    'http://intranet/secret',
    'https://user:pass@example.org/',
  ])('rejects disallowed input %s without calling shell.openExternal', async (input) => {
    await expect(invokeOpenExternal(input)).rejects.toMatchObject({
      name: 'CodesignError',
      code: 'IPC_BAD_INPUT',
    });
    expect(openExternal).not.toHaveBeenCalled();
  });
});
