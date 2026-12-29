import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { deflateSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CLAUDE_MEM_SCHEMA_VERSION,
  createClaudeMemRecallHost,
  createClaudeMemRun,
  extractTimelineIdTokens,
  parseSafeClaudeMemJson,
  redactClaudeMemText,
  validateClaudeMemBaseUrl,
} from './claude-mem-network';

const servers: Array<ReturnType<typeof createServer>> = [];

async function startLoopbackServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

describe('claude-mem-network', () => {
  it('performs zero work and returns undefined when disabled or missing project', () => {
    expect(createClaudeMemRun(null)).toBeUndefined();
    expect(createClaudeMemRun(undefined)).toBeUndefined();
    expect(
      createClaudeMemRun({
        claudeMem: {
          enabled: false,
          baseUrl: 'http://127.0.0.1:37777',
          project: 'demo',
          allowRemote: false,
          allowSave: false,
          timeoutMs: 5000,
        },
      }),
    ).toBeUndefined();
    expect(
      createClaudeMemRun({
        claudeMem: {
          enabled: true,
          baseUrl: 'http://127.0.0.1:37777',
          allowRemote: false,
          allowSave: false,
          timeoutMs: 5000,
        },
      }),
    ).toBeUndefined();
  });

  it('enforces loopback-only defaults, IPv4-mapped loopback, and strict URL hygiene', () => {
    expect(validateClaudeMemBaseUrl('http://127.0.0.1:37777').hostname).toBe('127.0.0.1');
    expect(validateClaudeMemBaseUrl('http://localhost:37777').hostname).toBe('localhost');
    expect(validateClaudeMemBaseUrl('http://[::1]:37777').hostname).toBe('[::1]');
    expect(validateClaudeMemBaseUrl('http://[::ffff:127.0.0.1]:37777').hostname).toContain('ffff');
    expect(validateClaudeMemBaseUrl('https://memory.example.com:8443', true).protocol).toBe(
      'https:',
    );

    for (const bad of [
      'http://example.com:37777',
      'http://10.0.0.5:37777',
      'http://127.0.0.%31:37777',
      'http://[::1%25eth0]:37777',
      'http://user:pass@127.0.0.1:37777',
      'http://127.0.0.1:37777/api',
      'http://127.0.0.1:37777?x=1',
      'http://127.0.0.1:37777#frag',
    ]) {
      expect(() => validateClaudeMemBaseUrl(bad, false)).toThrow();
    }
    expect(() => validateClaudeMemBaseUrl('http://memory.example.com:37777', true)).toThrow(
      /https:\/\//,
    );
  });

  it('handles GET /api/health, GET /api/search, GET /api/timeline, POST /api/observations/batch over loopback', async () => {
    const seenRequests: Array<{
      url: string;
      method: string;
      headers: IncomingMessage['headers'];
      body: string;
    }> = [];

    const { baseUrl } = await startLoopbackServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        seenRequests.push({
          url: req.url ?? '',
          method: req.method ?? '',
          headers: req.headers,
          body,
        });
        if (req.url === '/api/health') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true, status: 'ready' }));
          return;
        }
        if (req.url?.startsWith('/api/search')) {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              observations: [
                {
                  id: 11,
                  title: 'Keep <private>secret</private> safe',
                  type: 'decision',
                  project: 'proj-a',
                  facts: ['token sk-proj-abcdefghijklmnop1234'],
                  narrative: 'Valid record',
                  text: null,
                },
                {
                  id: 99,
                  title: 'Cross project leak',
                  type: 'decision',
                  project: 'proj-b',
                  facts: [],
                  narrative: 'Must drop',
                },
                {
                  id: 100,
                  title: 'Missing project',
                  type: 'decision',
                  facts: [],
                },
              ],
            }),
          );
          return;
        }
        if (req.url?.startsWith('/api/timeline')) {
          const text = [
            '## Timeline for query: "design',
            '| ID | Time | T | Title | Tokens |',
            '|----|------|---|-------|--------|',
            '| #999 | 09:00 | 🟣 | Preamble echo fake row | ~10 |',
            'This search used keyword matching.',
            '',
            '**💬 User Prompt #1**',
            '| ID | Time | T | Title | Tokens |',
            '|----|------|---|-------|--------|',
            '| #888 | 09:01 | 🟣 | Inside user prompt | ~10 |',
            '',
            '**packages/shared/src/config.ts**',
            '| ID | Time | T | Title | Tokens |',
            '|----|------|---|-------|--------|',
            '| #11 | 10:00 | 🟣 | Real row | ~15 |',
            '| #12345678901234567890 | 10:01 | 🔵 | 20-digit row | ~20 |',
          ].join('\n');
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ content: [{ type: 'text', text }] }));
          return;
        }
        if (req.url === '/api/observations/batch') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            '{"observations":[{"id":12345678901234567890,"title":"20-digit batch","project":"proj-a","facts":[],"narrative":"ok"},{"id":99,"title":"Wrong project","project":"proj-b","facts":[]}]}',
          );
          return;
        }
        res.writeHead(404).end();
      });
    });

    const host = createClaudeMemRecallHost({ baseUrl, authToken: 'secret-token-value' });
    expect(host.schemaVersion).toBe(CLAUDE_MEM_SCHEMA_VERSION);

    const health = await host.health();
    expect(health).toEqual({
      schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
      ok: true,
      status: 'ready',
    });
    expect(seenRequests[0]?.headers.authorization).toBeUndefined();
    expect(seenRequests[0]?.headers['user-agent']).toBe('claude-mem-open-codesign/0.1.0');
    expect(seenRequests[0]?.headers.origin).toBeUndefined();

    const search = await host.search({
      project: 'proj-a',
      query: 'tokens',
      obsType: 'decision',
      limit: 5,
    });
    expect(seenRequests[1]?.url).toContain('format=json');
    expect(seenRequests[1]?.url).toContain('obs_type=decision');
    expect(search.observations).toHaveLength(1);
    expect(search.observations[0]?.title).toBe('Keep [REDACTED] safe');
    expect(search.observations[0]?.facts[0]).toBe('token [REDACTED_SECRET]');

    const timeline = await host.timeline({ project: 'proj-a', query: 'design' });
    expect(timeline.ok).toBe(true);
    expect(timeline.observationIds).toEqual(['11', '12345678901234567890']);

    const batch = await host.observationsBatch({
      project: 'proj-a',
      ids: [...timeline.observationIds, 99],
    });
    expect(seenRequests[3]?.body).toBe(
      '{"ids":[11,12345678901234567890,99],"project":"proj-a","countAccess":false}',
    );
    expect(batch.observations.map((o) => o.id)).toEqual(['12345678901234567890']);
  });

  it('supports multi-member deflate and rejects redirects, empty health {}, isError timelines, trailing EOS bytes, oversized/deep JSON, and NaN', async () => {
    let mode:
      | 'multi-deflate'
      | 'redirect'
      | 'empty-health'
      | 'timeline-error'
      | 'gzip-trailing'
      | 'deflate-trailing'
      | 'oversized'
      | 'deep-json' = 'multi-deflate';

    const { baseUrl } = await startLoopbackServer((_req, res) => {
      if (mode === 'multi-deflate') {
        const df = Buffer.concat([
          deflateSync(Buffer.from('{"ok":')),
          deflateSync(Buffer.from('true,"status":"ok"}')),
        ]);
        res.writeHead(200, { 'content-encoding': 'deflate', 'content-length': String(df.length) });
        res.end(df);
        return;
      }
      if (mode === 'redirect') {
        res.writeHead(302, { location: 'http://127.0.0.1:1/evil' }).end();
        return;
      }
      if (mode === 'empty-health') {
        res.writeHead(200, { 'content-type': 'application/json' }).end('{}');
        return;
      }
      if (mode === 'timeline-error') {
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            isError: true,
            content: [
              {
                type: 'text',
                text: '**file.ts**\n| ID | Title |\n| --- | --- |\n| #42 | Should not extract |',
              },
            ],
          }),
        );
        return;
      }
      if (mode === 'gzip-trailing') {
        const gz = Buffer.concat([
          gzipSync(Buffer.from(JSON.stringify({ ok: true }))),
          Buffer.from('trailing'),
        ]);
        res.writeHead(200, { 'content-encoding': 'gzip', 'content-length': String(gz.length) });
        res.end(gz);
        return;
      }
      if (mode === 'deflate-trailing') {
        const df = Buffer.concat([
          deflateSync(Buffer.from(JSON.stringify({ ok: true }))),
          Buffer.from('trailing'),
        ]);
        res.writeHead(200, { 'content-encoding': 'deflate', 'content-length': String(df.length) });
        res.end(df);
        return;
      }
      if (mode === 'oversized') {
        const big = Buffer.alloc(1_048_577, 120);
        res.writeHead(200, { 'content-length': String(big.length) }).end(big);
        return;
      }
      const deep = `${'['.repeat(17)}1${']'.repeat(17)}`;
      res.writeHead(200, { 'content-type': 'application/json' }).end(deep);
    });

    const host = createClaudeMemRecallHost({ baseUrl });

    mode = 'multi-deflate';
    expect(await host.health()).toEqual({
      schemaVersion: CLAUDE_MEM_SCHEMA_VERSION,
      ok: true,
      status: 'ok',
    });

    mode = 'redirect';
    expect((await host.health()).ok).toBe(false);

    mode = 'empty-health';
    expect((await host.health()).ok).toBe(false);

    mode = 'timeline-error';
    const tl = await host.timeline({ project: 'p', anchor: 1 });
    expect(tl.ok).toBe(false);
    expect(tl.observationIds).toEqual([]);

    mode = 'gzip-trailing';
    expect((await host.health()).ok).toBe(false);

    mode = 'deflate-trailing';
    expect((await host.health()).ok).toBe(false);

    mode = 'oversized';
    expect((await host.health()).ok).toBe(false);

    mode = 'deep-json';
    expect((await host.search({ project: 'p', query: 'q' })).ok).toBe(false);

    expect(() => parseSafeClaudeMemJson('{"x": NaN}')).toThrow(/Non-finite/);
    expect(() => parseSafeClaudeMemJson(`{"x": ${'9'.repeat(4301)}}`)).toThrow(/4300/);
  });

  it('extracts <=20-digit structural timeline IDs, isolates User Prompt/preamble echoes, and redacts <private> linearly', () => {
    expect(
      extractTimelineIdTokens(
        'User Prompt #12\n**note**\n| ID | Time | T | Title | Tokens |\n|----|------|---|-------|--------|\n| #999 | 10:00 | 🟣 | FAKE | ~10 |',
      ),
    ).toEqual([]);

    expect(
      extractTimelineIdTokens(
        [
          '# Timeline for query: "secret"',
          'Found observation matching "secret"',
          '| ID | Time | T | Title | Tokens |',
          '|----|------|---|-------|--------|',
          '| #101 | 09:00 | 🟣 | Echoed | ~10 |',
          '',
          '**Anchor:** #101',
          '| ID | Time | T | Title | Tokens |',
          '|----|------|---|-------|--------|',
          '| #102 | 09:01 | 🟣 | Anchor fake | ~10 |',
          '',
          '**Window:** 3 before / 3 after',
          '| ID | Time | T | Title | Tokens |',
          '|----|------|---|-------|--------|',
          '| #103 | 09:02 | 🟣 | Window fake | ~10 |',
        ].join('\n'),
      ),
    ).toEqual([]);

    const tokens = extractTimelineIdTokens(
      [
        '**a.ts**',
        '| ID | Time | T | Title | Tokens |',
        '|----|------|---|-------|--------|',
        '| #0 | 10:00 | 🟣 | zero ignored | ~10 |',
        '| #12345678901234567890 | 10:01 | 🔵 | 20 digits accepted | ~10 |',
        '| #123456789012345678901 | 10:02 | 🔵 | 21 digits rejected | ~10 |',
      ].join('\n'),
    );
    expect(tokens).toEqual(['12345678901234567890']);

    const red = redactClaudeMemText(
      'before <private note="a > b">hidden <private>nested</private></private> after',
    );
    expect(red).toEqual({ text: 'before [REDACTED] after', redacted: true });
  });
});
