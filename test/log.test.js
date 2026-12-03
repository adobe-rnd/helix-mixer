/*
 * Copyright 2025 Adobe. All rights reserved.
 * This file is licensed to you under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License. You may obtain a copy
 * of the License at http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software distributed under
 * the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR REPRESENTATIONS
 * OF ANY KIND, either express or implied. See the License for the specific language
 * governing permissions and limitations under the License.
 */

// @ts-nocheck

import assert from 'node:assert';
import sinon from 'sinon';
import { main } from '../src/index.js';
import { logRequest, note, pickHeaders } from '../src/log.js';
import { TEST_CONTEXT } from './util.js';

const ORIGIN = 'main--site--org.aem.live';

const MIXER_CONFIG = {
  inlineNav: true,
  patterns: { default: 'main' },
  backends: {
    main: {
      origin: ORIGIN,
      headers: { 'x-backend-secret': 'do-not-log' },
    },
  },
};

const PAGE = '<html><head><meta name="nav" content="/nav"></head><body><header></header><main></main></body></html>';

/**
 * @param {string[]} calls
 */
function mockFetch(calls) {
  return async (url) => {
    const { host, pathname } = new URL(url);
    calls.push(`${host}${pathname}`);
    if (host === 'config.aem.page') {
      return new Response(JSON.stringify({ public: { mixerConfig: MIXER_CONFIG } }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    if (pathname === '/nav.plain.html') {
      return new Response('<nav>nav</nav>', { headers: { 'content-type': 'text/html' } });
    }
    return new Response(PAGE, {
      headers: { 'content-type': 'text/html', 'cf-cache-status': 'MISS', 'set-cookie': 'a=b' },
    });
  };
}

describe('request logging', () => {
  const originalFetch = globalThis.fetch;
  let logs;

  beforeEach(() => {
    logs = ['debug', 'log', 'info', 'warn', 'error'].reduce((acc, level) => {
      acc[level] = sinon.stub(console, level);
      return acc;
    }, {});
  });

  afterEach(() => {
    sinon.restore();
    globalThis.fetch = originalFetch;
  });

  describe('main', () => {
    const request = (headers = {}) => new Request('https://main--site--org.aem.network/page?q=1', {
      headers: {
        'cf-ray': 'ray-1',
        'x-forwarded-host': 'www.example.com',
        authorization: 'Bearer secret',
        'accept-language': 'en',
        ...headers,
      },
    });
    const context = () => ({ env: { HLX_CONFIG_SERVICE_TOKEN: 'token' } });

    it('writes a single log entry per request', async () => {
      const calls = [];
      globalThis.fetch = mockFetch(calls);
      const res = await main(request(), context());

      assert.strictEqual(res.status, 200);
      assert.deepStrictEqual(calls, [
        'config.aem.page/main--site--org/config.json',
        `${ORIGIN}/page`,
        `${ORIGIN}/nav.plain.html`,
      ]);
      assert.strictEqual(logs.info.callCount, 1);
      ['debug', 'log', 'warn', 'error'].forEach((level) => {
        assert.strictEqual(logs[level].callCount, 0, `unexpected console.${level}`);
      });

      const entry = logs.info.firstCall.args[0];
      assert.ok(typeof entry.duration === 'number');
      delete entry.duration;
      assert.deepStrictEqual(entry, {
        requestId: 'ray-1',
        method: 'GET',
        url: 'https://main--site--org.aem.network/page?q=1',
        headers: { 'x-forwarded-host': 'www.example.com' },
        siteKey: 'main--site--org',
        pattern: 'default',
        backend: {
          url: `https://${ORIGIN}/page?q=1`,
          status: 200,
          headers: { 'content-type': 'text/html', 'cf-cache-status': 'MISS' },
        },
        inlines: 1,
        status: 200,
        responseHeaders: {},
      });
      // the resolved config (incl. backend headers) is never logged
      assert.ok(!JSON.stringify(entry).includes('do-not-log'));
    });

    it('logs all headers, redacted, when debug is requested', async () => {
      globalThis.fetch = mockFetch([]);
      await main(request({ 'x-mixer-debug': '1' }), context());

      assert.strictEqual(logs.info.callCount, 1);
      const entry = logs.info.firstCall.args[0];
      assert.strictEqual(entry.headers.authorization, '[redacted]');
      assert.strictEqual(entry.headers['accept-language'], 'en');
      assert.strictEqual(entry.backend.requestHeaders.authorization, '[redacted]');
      assert.strictEqual(entry.backend.requestHeaders['x-backend-secret'], '[redacted]');
      assert.strictEqual(entry.backend.responseHeaders['set-cookie'], '[redacted]');
      assert.strictEqual(entry.backend.responseHeaders['cf-cache-status'], 'MISS');
      assert.ok(entry.responseHeaders['content-type']);
    });

    it('logs error responses', async () => {
      globalThis.fetch = async () => new Response('', { status: 404 });
      const res = await main(request(), context());

      assert.strictEqual(res.status, 404);
      assert.strictEqual(logs.info.callCount, 1);
      const entry = logs.info.firstCall.args[0];
      assert.strictEqual(entry.status, 404);
      assert.strictEqual(entry.configNotFound, true);
      assert.strictEqual(entry.backend.status, 404);
      assert.strictEqual(logs.warn.callCount, 0);
    });
  });

  describe('logRequest', () => {
    it('works without a config or recorded fields', () => {
      const info = sinon.stub();
      const ctx = TEST_CONTEXT({ log: { info }, requestId: 'r-1' });
      delete ctx.config;
      logRequest(ctx, new Response('', { status: 404, headers: { 'x-error': 'missing org' } }));
      assert.deepStrictEqual(info.firstCall.args[0], {
        requestId: 'r-1',
        method: 'GET',
        headers: {},
        status: 404,
        responseHeaders: { 'x-error': 'missing org' },
      });
    });

    it('includes recorded fields', () => {
      const info = sinon.stub();
      const ctx = TEST_CONTEXT({ log: { info } });
      note(ctx, { networkOrigin: 'main--site--org.domains.aem.network' });
      note(ctx, { originOverride: '*.example.com' });
      logRequest(ctx, new Response(''));
      const entry = info.firstCall.args[0];
      assert.strictEqual(entry.networkOrigin, 'main--site--org.domains.aem.network');
      assert.strictEqual(entry.originOverride, '*.example.com');
    });
  });

  describe('pickHeaders', () => {
    it('picks present headers from Headers and plain objects', () => {
      const names = ['a', 'b'];
      assert.deepStrictEqual(pickHeaders(new Headers({ a: '1', c: '3' }), names), { a: '1' });
      assert.deepStrictEqual(pickHeaders({ b: '2', c: '3' }, names), { b: '2' });
      assert.deepStrictEqual(pickHeaders(undefined, names), {});
    });
  });
});
