import { readFileSync, realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { getGlobalDispatcher } from 'undici';
import { describe, expect, it, vi } from 'vitest';
import { _resetTlsOverrideForTesting, setOutboundProxyUrl, withTlsBypass } from './tls-override';

vi.mock('./logger', () => ({
  getLogger: () => ({ warn: vi.fn(), error: vi.fn() }),
}));

describe('bundled pi HTTP runtime', () => {
  it('uses the same installed Undici version as the application external', () => {
    const appRequire = createRequire(import.meta.url);
    const piRequire = createRequire(
      realpathSync(
        new URL('../../node_modules/@earendil-works/pi-coding-agent/package.json', import.meta.url),
      ),
    );
    const version = (from: ReturnType<typeof createRequire>): string => {
      const metadata = JSON.parse(readFileSync(from.resolve('undici/package.json'), 'utf8')) as {
        version: string;
      };
      return metadata.version;
    };

    // electron-vite resolves bundled pi's external production dependencies
    // from the app. Checking the nested install alone misses a runtime mismatch.
    expect(version(appRequire)).toBe(version(piRequire));
  });

  it('bridges the app dispatcher to native fetch and restores it after a request', async () => {
    const server = createServer((_request, response) => response.end('runtime-ok'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const original = getGlobalDispatcher();
    try {
      const address = server.address();
      if (address === null || typeof address === 'string') throw new Error('Missing test port');
      const text = await withTlsBypass(true, async () => {
        expect(getGlobalDispatcher()).not.toBe(original);
        const response = await fetch(`http://127.0.0.1:${address.port}/`);
        return response.text();
      });
      expect(text).toBe('runtime-ok');
      expect(getGlobalDispatcher()).toBe(original);
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it('routes native fetch through a configured loopback HTTP proxy and restores direct traffic when cleared', async () => {
    const origin = createServer((_request, response) => response.end('direct-origin'));
    const proxyRequests: string[] = [];
    const proxy = createServer((request, response) => {
      proxyRequests.push(request.url ?? '');
      response.end('via-proxy');
    });
    await new Promise<void>((resolve) => origin.listen(0, '127.0.0.1', resolve));
    await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
    const prevNoProxy = process.env['NO_PROXY'];
    const prevLowerNoProxy = process.env['no_proxy'];
    delete process.env['NO_PROXY'];
    delete process.env['no_proxy'];

    try {
      const originAddr = origin.address();
      const proxyAddr = proxy.address();
      if (
        originAddr === null ||
        typeof originAddr === 'string' ||
        proxyAddr === null ||
        typeof proxyAddr === 'string'
      ) {
        throw new Error('Missing test server port');
      }

      setOutboundProxyUrl(`http://127.0.0.1:${proxyAddr.port}`);
      const proxied = await fetch(`http://127.0.0.1:${originAddr.port}/v1/models`);
      expect(await proxied.text()).toBe('via-proxy');
      expect(proxyRequests).toEqual([`http://127.0.0.1:${originAddr.port}/v1/models`]);

      const proxiedWithTlsBypass = await withTlsBypass(true, async () => {
        const res = await fetch(`http://127.0.0.1:${originAddr.port}/v1/chat`);
        return res.text();
      });
      expect(proxiedWithTlsBypass).toBe('via-proxy');
      expect(proxyRequests).toHaveLength(2);

      setOutboundProxyUrl('');
      const direct = await fetch(`http://127.0.0.1:${originAddr.port}/v1/direct`);
      expect(await direct.text()).toBe('direct-origin');
      expect(proxyRequests).toHaveLength(2);
    } finally {
      _resetTlsOverrideForTesting();
      if (prevNoProxy !== undefined) process.env['NO_PROXY'] = prevNoProxy;
      if (prevLowerNoProxy !== undefined) process.env['no_proxy'] = prevLowerNoProxy;
      origin.closeAllConnections();
      proxy.closeAllConnections();
      await Promise.all([
        new Promise<void>((resolve, reject) =>
          origin.close((error) => (error ? reject(error) : resolve())),
        ),
        new Promise<void>((resolve, reject) =>
          proxy.close((error) => (error ? reject(error) : resolve())),
        ),
      ]);
    }
  });
});
