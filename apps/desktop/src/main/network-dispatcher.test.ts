import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { createServer as createHttpsServer, type Server as HttpsServer } from 'node:https';
import { connect as netConnect, type Socket } from 'node:net';
import { EnvHttpProxyAgent, getGlobalDispatcher } from 'undici';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { loggerWarn, loggerError } = vi.hoisted(() => ({
  loggerWarn: vi.fn(),
  loggerError: vi.fn(),
}));

vi.mock('./logger', () => ({
  getLogger: () => ({
    warn: loggerWarn,
    error: loggerError,
    info: vi.fn(),
    debug: vi.fn(),
  }),
}));

import {
  _resetNetworkDispatcherForTesting,
  buildMergedNoProxy,
  getTlsBypassRefCount,
  parseHttpProxyUrl,
  setGlobalProxyUrl,
  shutdownNetworkDispatcher,
} from './network-dispatcher';
import { withTlsBypass } from './tls-override';

// Minimal in-memory self-signed X.509 v3 cert builder (ECDSA P-256) so tests
// exercise real TLS handshakes with zero committed keys or external OpenSSL CLI.
function derLen(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  let n = length;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
function derTag(tag: number, content: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLen(content.length), content]);
}
function derSeq(items: Buffer[]): Buffer {
  return derTag(0x30, Buffer.concat(items));
}
function derSet(items: Buffer[]): Buffer {
  return derTag(0x31, Buffer.concat(items));
}
function derOid(oid: string): Buffer {
  const parts = oid.split('.').map(Number);
  const out: number[] = [(parts[0] ?? 0) * 40 + (parts[1] ?? 0)];
  for (let i = 2; i < parts.length; i += 1) {
    let v = parts[i] ?? 0;
    const enc: number[] = [v & 0x7f];
    v >>= 7;
    while (v > 0) {
      enc.unshift((v & 0x7f) | 0x80);
      v >>= 7;
    }
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}
function derInt(value: Buffer): Buffer {
  const padded = (value[0] ?? 0) & 0x80 ? Buffer.concat([Buffer.from([0]), value]) : value;
  return derTag(0x02, padded);
}
function derBitString(bytes: Buffer): Buffer {
  return derTag(0x03, Buffer.concat([Buffer.from([0]), bytes]));
}
function derUtcTime(date: Date): Buffer {
  const pad = (n: number) => String(n).padStart(2, '0');
  const text = `${String(date.getUTCFullYear()).slice(-2)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  return derTag(0x17, Buffer.from(text, 'ascii'));
}
function createSelfSignedCert(): { key: string; cert: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
  const sigAlg = derSeq([derOid('1.2.840.10045.4.3.2')]); // ecdsa-with-SHA256
  const cnName = derSeq([
    derSet([derSeq([derOid('2.5.4.3'), derTag(0x0c, Buffer.from('example.invalid', 'utf8'))])]),
  ]);
  const now = Date.now();
  const validity = derSeq([
    derUtcTime(new Date(now - 86_400_000)),
    derUtcTime(new Date(now + 7 * 86_400_000)),
  ]);
  const sanValue = derSeq([
    derTag(0x82, Buffer.from('example.invalid', 'ascii')),
    derTag(0x82, Buffer.from('localhost', 'ascii')),
    derTag(0x87, Buffer.from([127, 0, 0, 1])),
  ]);
  const extensions = derTag(0xa3, derSeq([derSeq([derOid('2.5.29.17'), derTag(0x04, sanValue)])]));
  const tbs = derSeq([
    derTag(0xa0, derInt(Buffer.from([2]))), // v3
    derInt(Buffer.from([1])),
    sigAlg,
    cnName,
    validity,
    cnName,
    spkiDer,
    extensions,
  ]);
  const signature = sign('sha256', tbs, privateKey);
  const certDer = derSeq([tbs, sigAlg, derBitString(signature)]);
  const b64 =
    certDer
      .toString('base64')
      .match(/.{1,64}/g)
      ?.join('\n') ?? '';
  return {
    key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
    cert: `-----BEGIN CERTIFICATE-----\n${b64}\n-----END CERTIFICATE-----\n`,
  };
}

async function listen(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
  host = '127.0.0.1',
): Promise<{ server: Server; port: number }> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  const addr = server.address();
  if (addr === null || typeof addr === 'string') throw new Error('Missing bound port');
  return { server, port: addr.port };
}

async function listenHttps(
  tlsOpts: { key: string; cert: string },
  handler: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<{ server: HttpsServer; port: number }> {
  const server = createHttpsServer(tlsOpts, handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  if (addr === null || typeof addr === 'string') throw new Error('Missing bound port');
  return { server, port: addr.port };
}

async function closeServer(server: Server | HttpsServer): Promise<void> {
  server.closeAllConnections();
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('network-dispatcher', () => {
  const savedNoProxy = process.env['NO_PROXY'];
  const savedLowerNoProxy = process.env['no_proxy'];

  beforeEach(() => {
    _resetNetworkDispatcherForTesting();
    loggerWarn.mockReset();
    loggerError.mockReset();
    delete process.env['NO_PROXY'];
    delete process.env['no_proxy'];
  });

  afterEach(async () => {
    await shutdownNetworkDispatcher();
    _resetNetworkDispatcherForTesting();
    if (savedNoProxy === undefined) delete process.env['NO_PROXY'];
    else process.env['NO_PROXY'] = savedNoProxy;
    if (savedLowerNoProxy === undefined) delete process.env['no_proxy'];
    else process.env['no_proxy'] = savedLowerNoProxy;
  });

  it('validates HTTP(S) proxy URLs and rejects paths, queries, hashes, control chars, and bad credentials', () => {
    expect(parseHttpProxyUrl('http://127.0.0.1:7890')).toBe('http://127.0.0.1:7890');
    expect(parseHttpProxyUrl('http://127.0.0.1:7890/')).toBe('http://127.0.0.1:7890');
    expect(parseHttpProxyUrl('  https://proxy.corp.local:8443  ')).toBe(
      'https://proxy.corp.local:8443',
    );
    expect(parseHttpProxyUrl('http://user:p%40ss@127.0.0.1:7890')).toBe(
      'http://user:p%40ss@127.0.0.1:7890',
    );
    expect(parseHttpProxyUrl('')).toBeNull();
    expect(parseHttpProxyUrl('   ')).toBeNull();
    expect(parseHttpProxyUrl('socks5://127.0.0.1:1080')).toBeNull();
    expect(parseHttpProxyUrl('ftp://127.0.0.1:21')).toBeNull();
    expect(parseHttpProxyUrl('http://')).toBeNull();
    expect(parseHttpProxyUrl('not-a-url')).toBeNull();
    expect(parseHttpProxyUrl('http://127.0.0.1:7890/pac')).toBeNull();
    expect(parseHttpProxyUrl('http://127.0.0.1:7890?a=1')).toBeNull();
    expect(parseHttpProxyUrl('http://127.0.0.1:7890#frag')).toBeNull();
    expect(parseHttpProxyUrl('http://user:100%pass@127.0.0.1:7890')).toBeNull();
    expect(parseHttpProxyUrl('http://127.0.0.1:7890\nfoo')).toBeNull();
    expect(parseHttpProxyUrl('http://127.0.0.1:\t7890')).toBeNull();
  });

  it('merges loopback hosts with user NO_PROXY without duplicates and honors lowercase no_proxy first', () => {
    expect(buildMergedNoProxy('internal.corp, LOCALHOST, .svc.cluster.local')).toBe(
      'localhost,127.0.0.1,::1,internal.corp,.svc.cluster.local',
    );
    process.env['NO_PROXY'] = 'upper.invalid';
    process.env['no_proxy'] = 'lower.invalid';
    expect(buildMergedNoProxy()).toBe('localhost,127.0.0.1,::1,lower.invalid');
  });

  it('keeps state atomic when given an invalid proxy URL and never leaks tlsBypassRefCount', async () => {
    const initial = getGlobalDispatcher();
    expect(() => setGlobalProxyUrl('http://127.0.0.1:7890/pac')).toThrow(/Invalid HTTP\(S\) proxy/);
    expect(getGlobalDispatcher()).toBe(initial);

    await withTlsBypass(true, async () => {
      expect(getTlsBypassRefCount()).toBe(1);
      expect(() => setGlobalProxyUrl('http://user:100%pass@127.0.0.1:7890')).toThrow();
    });
    expect(getTlsBypassRefCount()).toBe(0);
    expect(getGlobalDispatcher()).toBe(initial);
  });

  it('routes external fetch through a real local HTTP proxy while bypassing loopback (v4/v6) and NO_PROXY hosts', async () => {
    const proxiedUrls: string[] = [];
    const directHits: string[] = [];

    const proxy = await listen((req, res) => {
      proxiedUrls.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`via-proxy:${req.url}`);
    });
    const localTarget = await listen((req, res) => {
      directHits.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`direct:${req.url}`);
    });
    const ipv6Target = await listen((req, res) => {
      directHits.push(`v6:${req.url ?? ''}`);
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`direct-v6:${req.url}`);
    }, '::1');

    try {
      process.env['NO_PROXY'] = 'custom-bypass.invalid';
      setGlobalProxyUrl(`http://127.0.0.1:${proxy.port}`);

      // External hostname routes through the local proxy server.
      const externalRes = await fetch('http://example.invalid/v1/models');
      expect(await externalRes.text()).toBe('via-proxy:http://example.invalid/v1/models');
      expect(proxiedUrls).toEqual(['http://example.invalid/v1/models']);

      // Loopback 127.0.0.1, localhost, and [::1] bypass the proxy.
      expect(await (await fetch(`http://127.0.0.1:${localTarget.port}/health`)).text()).toBe(
        'direct:/health',
      );
      expect(await (await fetch(`http://localhost:${localTarget.port}/ollama`)).text()).toBe(
        'direct:/ollama',
      );
      expect(await (await fetch(`http://[::1]:${ipv6Target.port}/ping`)).text()).toBe(
        'direct-v6:/ping',
      );
      expect(directHits).toEqual(['/health', '/ollama', 'v6:/ping']);
      expect(proxiedUrls).toHaveLength(1);

      // Host listed in NO_PROXY bypasses the proxy.
      await expect(fetch('http://custom-bypass.invalid/ping')).rejects.toThrow();
      expect(proxiedUrls).toHaveLength(1);

      // Wildcard NO_PROXY='*' bypasses all hosts including example.invalid.
      process.env['NO_PROXY'] = '*';
      setGlobalProxyUrl(`http://127.0.0.1:${proxy.port}`);
      await expect(fetch('http://example.invalid/wildcard')).rejects.toThrow();
      expect(proxiedUrls).toHaveLength(1);
    } finally {
      await closeServer(proxy.server);
      await closeServer(localTarget.server);
      await closeServer(ipv6Target.server);
    }
  });

  it('enforces and bypasses self-signed HTTPS over both HTTP CONNECT proxy tunnel and direct loopback', async () => {
    const tlsCert = createSelfSignedCert();
    const httpsTarget = await listenHttps(tlsCert, (req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end(`https-ok:${req.url}`);
    });

    const connectTargets: string[] = [];
    const connectProxy = await listen((_req, res) => {
      res.writeHead(405);
      res.end();
    });
    connectProxy.server.on('connect', (req, clientSocket: Socket, head) => {
      connectTargets.push(req.url ?? '');
      // Tunnel CONNECT to our local self-signed HTTPS server.
      const upstream = netConnect(httpsTarget.port, '127.0.0.1', () => {
        clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length > 0) upstream.write(head);
        upstream.pipe(clientSocket);
        clientSocket.pipe(upstream);
      });
      upstream.on('error', () => clientSocket.destroy());
      clientSocket.on('error', () => upstream.destroy());
    });

    try {
      setGlobalProxyUrl(`http://127.0.0.1:${connectProxy.port}`);

      // Strict mode rejects self-signed HTTPS both through CONNECT tunnel and direct loopback.
      await expect(fetch('https://example.invalid/strict')).rejects.toThrow();
      await expect(fetch(`https://127.0.0.1:${httpsTarget.port}/strict-local`)).rejects.toThrow();

      // Inside withTlsBypass(true), both proxied CONNECT tunnel and direct loopback succeed.
      await withTlsBypass(true, async () => {
        const proxiedRes = await fetch('https://example.invalid/bypassed');
        expect(await proxiedRes.text()).toBe('https-ok:/bypassed');
        const directRes = await fetch(`https://127.0.0.1:${httpsTarget.port}/bypassed-local`);
        expect(await directRes.text()).toBe('https-ok:/bypassed-local');
      });
      expect(connectTargets.some((t) => t.startsWith('example.invalid:'))).toBe(true);

      // After exiting withTlsBypass, strict TLS verification is restored.
      await expect(fetch('https://example.invalid/strict-after')).rejects.toThrow();
      await expect(
        fetch(`https://127.0.0.1:${httpsTarget.port}/strict-local-after`),
      ).rejects.toThrow();
    } finally {
      await closeServer(connectProxy.server);
      await closeServer(httpsTarget.server);
    }
  });

  it('caches paired strict/loose proxy dispatchers, handles mid-flight proxy changes/clears/errors, and shuts down silently', async () => {
    const proxyBUrls: string[] = [];
    const proxyA = await listen((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('proxyA');
    });
    const proxyB = await listen((req, res) => {
      proxyBUrls.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('proxyB');
    });

    try {
      const initial = getGlobalDispatcher();
      setGlobalProxyUrl(`http://127.0.0.1:${proxyA.port}`);
      const strictProxyA = getGlobalDispatcher();
      expect(strictProxyA).toBeInstanceOf(EnvHttpProxyAgent);

      const strictACloseSpy = vi.spyOn(strictProxyA, 'close');

      // Entering & exiting withTlsBypass caches the strict/loose pair without closing strictProxyA.
      await withTlsBypass(true, async () => {
        const looseProxyA = getGlobalDispatcher();
        expect(looseProxyA).toBeInstanceOf(EnvHttpProxyAgent);
        expect(looseProxyA).not.toBe(strictProxyA);
        expect(strictACloseSpy).not.toHaveBeenCalled();

        // Nested withTlsBypass reuses the exact same looseProxyA.
        await withTlsBypass(true, async () => {
          expect(getGlobalDispatcher()).toBe(looseProxyA);
        });
      });
      expect(getGlobalDispatcher()).toBe(strictProxyA);
      expect(strictACloseSpy).not.toHaveBeenCalled();

      // Throwing inside withTlsBypass restores strictProxyA and zeroes refcount.
      await expect(
        withTlsBypass(true, async () => {
          throw new Error('upstream boom');
        }),
      ).rejects.toThrow('upstream boom');
      expect(getTlsBypassRefCount()).toBe(0);
      expect(getGlobalDispatcher()).toBe(strictProxyA);

      // Updating proxy mid-flight closes old pair A and keeps proxy B after release.
      await withTlsBypass(true, async () => {
        setGlobalProxyUrl(`http://127.0.0.1:${proxyB.port}`);
        expect(strictACloseSpy).toHaveBeenCalled();
        const r = await fetch('http://example.invalid/step2');
        expect(await r.text()).toBe('proxyB');
      });
      const strictProxyB = getGlobalDispatcher();
      expect(strictProxyB).toBeInstanceOf(EnvHttpProxyAgent);
      expect(await (await fetch('http://example.invalid/step3')).text()).toBe('proxyB');
      expect(proxyBUrls).toEqual(['http://example.invalid/step2', 'http://example.invalid/step3']);

      // Clearing proxy mid-flight inside withTlsBypass switches to loose direct agent, then restores initial on release.
      await withTlsBypass(true, async () => {
        setGlobalProxyUrl(null);
        expect(getGlobalDispatcher()).not.toBeInstanceOf(EnvHttpProxyAgent);
        expect(getGlobalDispatcher()).not.toBe(initial);
      });
      expect(getGlobalDispatcher()).toBe(initial);

      // Shutdown during an active withTlsBypass releases quietly without false log.error.
      await withTlsBypass(true, async () => {
        await shutdownNetworkDispatcher();
        expect(getGlobalDispatcher()).toBe(initial);
      });
      expect(loggerError).not.toHaveBeenCalled();
    } finally {
      await closeServer(proxyA.server);
      await closeServer(proxyB.server);
    }
  });
});
