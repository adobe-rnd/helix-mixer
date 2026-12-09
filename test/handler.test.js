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

import assert from 'node:assert';
import handler from '../src/handler.js';
import { TEST_CONTEXT } from './util.js';

describe('handler tests', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    if (originalFetch) {
      globalThis.fetch = originalFetch;
    }
  });

  it('copies x-cache-tag into cache-tag when only x-cache-tag is present', async () => {
    const backendUrl = 'https://backend.example/internal';
    globalThis.fetch = async (url) => {
      assert.strictEqual(url.toString(), backendUrl);
      return new Response('ok', {
        status: 200,
        headers: {
          'x-cache-tag': 'tag-a,tag-b',
          'content-type': 'text/plain',
        },
      });
    };

    const ctx = TEST_CONTEXT({
      url: new URL('https://service.example/some/path'),
      config: {
        protocol: 'https',
        origin: 'backend.example',
        pathname: '/internal',
        inlineNav: false,
        inlineFooter: false,
      },
    });

    const res = await handler(ctx);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('x-cache-tag'), 'tag-a,tag-b');
    assert.strictEqual(res.headers.get('cache-tag'), 'tag-a,tag-b');
  });

  it('forwards backend headers (from originOverrides) to the backend request', async () => {
    let sentInit;
    globalThis.fetch = async (_url, init) => {
      sentInit = init;
      return new Response('ok', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      });
    };

    const ctx = TEST_CONTEXT({
      url: new URL('https://service.example/some/path'),
      config: {
        protocol: 'https',
        origin: 'backend.example',
        pathname: '/internal',
        inlineNav: false,
        inlineFooter: false,
        backend: {
          origin: 'backend.example',
          headers: { 'x-env': 'stage' },
        },
      },
    });

    const res = await handler(ctx);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(sentInit.headers['x-env'], 'stage');
  });

  it('forwards the original host as x-forwarded-host to the pipeline backend', async () => {
    let sentInit;
    globalThis.fetch = async (_url, init) => {
      sentInit = init;
      return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
    };

    const ctx = TEST_CONTEXT({
      url: new URL('https://main--site--org.aem.network/used/foo'),
      info: { headers: { host: 'main--site--org.aem.network' } },
      env: { PRODUCT_PIPELINE_TOKEN: Promise.resolve('tok') },
      config: {
        protocol: 'https',
        origin: 'pipeline-cloudflare.adobecommerce.live',
        pathname: '/used/foo',
        inlineNav: false,
        inlineFooter: false,
      },
    });

    const res = await handler(ctx);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(sentInit.headers['x-forwarded-host'], 'main--site--org.aem.network');
    assert.strictEqual(sentInit.headers['x-auth-token'], 'token tok');
  });

  it('preserves an existing x-forwarded-host to the pipeline backend', async () => {
    let sentInit;
    globalThis.fetch = async (_url, init) => {
      sentInit = init;
      return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
    };

    const ctx = TEST_CONTEXT({
      url: new URL('https://pipeline-cloudflare.adobecommerce.live/used/foo'),
      info: {
        headers: {
          host: 'pipeline-cloudflare.adobecommerce.live',
          'x-forwarded-host': 'www.example.com',
        },
      },
      env: { PRODUCT_PIPELINE_TOKEN: Promise.resolve('tok') },
      config: {
        protocol: 'https',
        origin: 'pipeline-cloudflare.adobecommerce.live',
        pathname: '/used/foo',
        inlineNav: false,
        inlineFooter: false,
      },
    });

    const res = await handler(ctx);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(sentInit.headers['x-forwarded-host'], 'www.example.com');
  });

  it('does not set x-forwarded-host for non-pipeline backends', async () => {
    let sentInit;
    globalThis.fetch = async (_url, init) => {
      sentInit = init;
      return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
    };

    const ctx = TEST_CONTEXT({
      url: new URL('https://service.example/some/path'),
      info: { headers: { host: 'service.example' } },
      config: {
        protocol: 'https',
        origin: 'backend.example',
        pathname: '/internal',
        inlineNav: false,
        inlineFooter: false,
      },
    });

    const res = await handler(ctx);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(sentInit.headers['x-forwarded-host'], undefined);
  });

  it('strips cf-cache-status header from backend response', async () => {
    const backendUrl = 'https://backend.example/internal';
    globalThis.fetch = async (url) => {
      assert.strictEqual(url.toString(), backendUrl);
      return new Response('ok', {
        status: 200,
        headers: {
          'cf-cache-status': 'HIT',
          'x-other': 'kept',
          'content-type': 'text/plain',
        },
      });
    };

    const ctx = TEST_CONTEXT({
      url: new URL('https://service.example/some/path'),
      config: {
        protocol: 'https',
        origin: 'backend.example',
        pathname: '/internal',
        inlineNav: false,
        inlineFooter: false,
      },
    });

    const res = await handler(ctx);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('cf-cache-status'), null);
    assert.strictEqual(res.headers.get('x-other'), 'kept');
  });
  describe('edge delivery path characters', () => {
    const send = async (origin, pathname, search = '') => {
      let sentUrl;
      globalThis.fetch = async (url) => {
        sentUrl = url.toString();
        return new Response('', { status: 301, headers: { location: '/new' } });
      };
      const ctx = TEST_CONTEXT({
        url: new URL(`https://www.example.com${pathname}${search}`),
        config: {
          protocol: 'https',
          origin,
          pathname,
          inlineNav: false,
          inlineFooter: false,
        },
      });
      const res = await handler(ctx);
      assert.strictEqual(res.status, 301);
      assert.strictEqual(res.headers.get('location'), '/new');
      return sentUrl;
    };

    ['main--site--org.aem.live', 'main--site--org.aem.page'].forEach((origin) => {
      it(`replaces spaces and parentheses for ${origin}`, async () => {
        assert.strictEqual(
          await send(origin, '/shop/Shirt%20(Blue)', '?a=(1)'),
          `https://${origin}/shop/Shirt__Blue_?a=(1)`,
        );
      });
    });

    ['main--site--org.aem.live', 'main--site--org.aem.page'].forEach((origin) => {
      ["/shop/men's+shirts,blue", '/shop/men%27s%2Bshirts%2Cblue', '/shop/men%27s%2bshirts%2cblue'].forEach((pathname) => {
        it(`rewrites apostrophes, plus signs and commas in ${pathname} for ${origin}`, async () => {
          assert.strictEqual(
            await send(origin, pathname, "?q='+,%27%2B%2C"),
            `https://${origin}/shop/men_s_shirts_blue?q=%27+,%27%2B%2C`,
          );
        });
      });
      [
        ['/caf%C3%A9', 404, 'Unsupported characters in path'],
        ['/a%F0%9F%98%80b', 404, 'Unsupported characters in path'],
        ['/a%2Fb', 404, 'Unsupported characters in path'],
        ['/a%5Cb', 404, 'Unsupported characters in path'],
        ['/a%zz', 404, 'Unsupported characters in path'],
        ['/a%E9b', 404, 'Unsupported characters in path'],
        ['/a%2520b', 404, 'Unsupported characters in path'],
        ['/a@b', 404, 'Unsupported characters in path'],
        ['/a(1)@b', 404, 'Unsupported characters in path'],
        ["/a'+,@b", 404, 'Unsupported characters in path'],
        ['/a%2527%252B%252C', 404, 'Unsupported characters in path'],
        ['/a//b', 400, 'Illegal path'],
        ['//evil.example/x', 400, 'Illegal path'],
        ['/a..b', 400, 'Illegal path'],
        [`/${'a'.repeat(950)}`, 400, 'Path too long (max length: 950)'],
        ['/a//b@', 404, 'Unsupported characters in path'],
        [`/@${'a'.repeat(950)}`, 404, 'Unsupported characters in path'],
        [`/..${'a'.repeat(950)}`, 400, 'Illegal path'],
      ].forEach(([pathname, status, message]) => {
        it(`rejects ${pathname.slice(0, 30)} locally with ${status} for ${origin}`, async () => {
          let fetches = 0;
          globalThis.fetch = async () => {
            fetches += 1;
            throw new Error('must not fetch invalid paths');
          };
          const ctx = TEST_CONTEXT({
            url: new URL('https://www.example.com/original'),
            config: { protocol: 'https', origin, pathname },
          });
          await assert.rejects(handler(ctx), (e) => {
            assert.strictEqual(e.response.status, status);
            assert.strictEqual(e.response.headers.get('x-error'), message);
            return true;
          });
          assert.strictEqual(fetches, 0);
        });
      });
    });

    ['/a/./b', '/a/%2e/b'].forEach((pathname) => {
      it(`normalizes dot segments before validating ${pathname}`, async () => {
        assert.strictEqual(
          await send('main--site--org.aem.live', pathname, '?a=(1)'),
          'https://main--site--org.aem.live/a/b?a=(1)',
        );
      });
    });

    it('keeps the configured non-EDS backend for a leading // path', async () => {
      assert.strictEqual(
        await send('backend.example', '//evil.example/x', '?a=(1)'),
        'https://backend.example//evil.example/x?a=(1)',
      );
    });

    it('rewrites encoded parentheses and preserves the query', async () => {
      assert.strictEqual(
        await send('main--site--org.aem.live', '/a%20%28b%29', '?q=%20%28b%29'),
        'https://main--site--org.aem.live/a__b_?q=%20%28b%29',
      );
    });

    it('checks the rewritten length rather than the encoded length', async () => {
      const pathname = `/${'%20'.repeat(949)}`;
      assert.strictEqual(
        await send('main--site--org.aem.live', pathname),
        `https://main--site--org.aem.live/${'_'.repeat(949)}`,
      );
    });

    it('leaves supported paths unchanged', async () => {
      assert.strictEqual(
        await send('main--site--org.aem.live', '/shop/Blue_Shirt-2'),
        'https://main--site--org.aem.live/shop/Blue_Shirt-2',
      );
    });

    ['backend.example', 'demo.adobeaem.workers.dev', 'main--site--org.aem.live.example.com'].forEach((origin) => {
      it(`keeps the path for ${origin}`, async () => {
        assert.strictEqual(
          await send(origin, "/shop/Shirt%20(Blue)'+,%27%2b%2c@%2F"),
          `https://${origin}/shop/Shirt%20(Blue)'+,%27%2b%2c@%2F`,
        );
      });
    });
  });

  describe('site token scoping', () => {
    const siteToken = 'token hlxtst_site-token';
    let sentInit;

    const send = async (origin, authorization, backendHeaders) => {
      globalThis.fetch = async (_url, init) => {
        sentInit = init;
        return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
      };
      const ctx = TEST_CONTEXT({
        url: new URL('https://main--site--org.aem.network/page'),
        info: { headers: { host: 'main--site--org.aem.network', authorization } },
        config: {
          protocol: 'https',
          origin,
          pathname: '/page',
          backend: { origin, ...(backendHeaders ? { headers: backendHeaders } : {}) },
        },
      });
      const res = await handler(ctx);
      assert.strictEqual(res.status, 200);
      return sentInit.headers;
    };

    [
      'main--site--org.aem.live',
      'main--site--org.aem.page',
      'demo.adobeaem.workers.dev',
      'pipeline-cloudflare.adobecommerce.live',
    ].forEach((origin) => {
      it(`forwards a site token to ${origin}`, async () => {
        assert.strictEqual((await send(origin, siteToken)).authorization, siteToken);
      });
    });

    [
      'backend.example',
      'pipeline-cloudflare.adobecommerce.live.example.com',
      'main--site--org.aem.live.example.com',
    ].forEach((origin) => {
      it(`strips a site token for ${origin}`, async () => {
        assert.strictEqual((await send(origin, siteToken)).authorization, undefined);
      });
    });

    it('strips an hlx_ site secret for non Edge Delivery backends', async () => {
      assert.strictEqual((await send('backend.example', 'token hlx_secret')).authorization, undefined);
    });

    it('forwards other authorization to any backend', async () => {
      assert.strictEqual((await send('backend.example', 'Bearer app-token')).authorization, 'Bearer app-token');
    });

    it('keeps authorization set in the backend config', async () => {
      const headers = await send('backend.example', siteToken, { authorization: 'Basic abc' });
      assert.strictEqual(headers.authorization, 'Basic abc');
    });
  });

  describe('conditional requests for inlined pages', () => {
    const NAV_URL = 'https://main--site--org.aem.live/nav.plain.html';
    const OLD = 'Mon, 01 Jan 2024 00:00:00 GMT';
    const NEW = 'Wed, 10 Jan 2024 00:00:00 GMT';
    let sentHeaders;

    const stubBackend = ({
      lastModified = true, navLastModified = true, navError = false, navStatus = 200,
      pageHeaders = {},
    } = {}) => {
      const lm = (date) => (lastModified ? { 'last-modified': date } : {});
      sentHeaders = undefined;
      globalThis.fetch = async (url, init) => {
        if (url.toString() === NAV_URL) {
          if (navError) {
            throw new TypeError('network down');
          }
          return new Response('<nav>new</nav>', {
            status: navStatus,
            headers: {
              'content-type': 'text/html',
              'cache-tag': 'nav-key',
              ...(navLastModified ? { 'last-modified': NEW } : {}),
            },
          });
        }
        sentHeaders = init.headers;
        if (Date.parse(init.headers['if-modified-since']) >= Date.parse(OLD)) {
          return new Response(null, { status: 304, headers: lm(OLD) });
        }
        return new Response('<meta name="nav" content="/nav">\n<header></header>', {
          status: 200,
          headers: {
            'content-type': 'text/html',
            ...lm(OLD),
            'cache-control': 'max-age=7200',
            'cache-tag': 'page-key',
            ...pageHeaders,
          },
        });
      };
    };

    const makeCtx = (headers, { pathname = '/page', inlineNav = true } = {}) => TEST_CONTEXT({
      url: new URL(`https://service.example${pathname}`),
      info: { headers },
      config: {
        protocol: 'https',
        origin: 'main--site--org.aem.live',
        pathname,
        inlineNav,
      },
    });

    it('removes conditional headers from the backend request', async () => {
      stubBackend();
      await handler(makeCtx({ 'if-modified-since': OLD, 'if-none-match': '"x"' }));
      assert.strictEqual(sentHeaders['if-modified-since'], undefined);
      assert.strictEqual(sentHeaders['if-none-match'], undefined);
    });

    ['/styles.css', '/footer.plain.html'].forEach((pathname) => {
      it(`forwards conditional headers for ${pathname}`, async () => {
        stubBackend();
        await handler(makeCtx({ 'if-modified-since': OLD, 'if-none-match': '"x"' }, { pathname }));
        assert.strictEqual(sentHeaders['if-modified-since'], OLD);
        assert.strictEqual(sentHeaders['if-none-match'], '"x"');
      });
    });

    it('forwards conditional headers when inlining is not configured', async () => {
      stubBackend();
      await handler(makeCtx({ 'if-modified-since': OLD }, { inlineNav: false }));
      assert.strictEqual(sentHeaders['if-modified-since'], OLD);
    });

    it('returns 304 when the merged page is not newer than if-modified-since', async () => {
      stubBackend();
      const res = await handler(makeCtx({ 'if-modified-since': NEW }));
      assert.strictEqual(res.status, 304);
      assert.strictEqual(await res.text(), '');
      assert.strictEqual(res.headers.get('last-modified'), NEW);
      assert.strictEqual(res.headers.get('cache-control'), 'max-age=7200');
      assert.deepStrictEqual(res.headers.get('cache-tag').split(',').sort(), ['nav-key', 'page-key']);
    });

    ['content-security-policy', 'content-security-policy-report-only'].forEach((name) => {
      const csp = "script-src 'nonce-new-nonce' 'strict-dynamic'";

      it(`omits ${name} from a synthesized 304 to preserve the cached HTML's nonce`, async () => {
        stubBackend({ pageHeaders: { [name]: csp } });
        const res = await handler(makeCtx({ 'if-modified-since': NEW }));
        assert.strictEqual(res.status, 304);
        assert.strictEqual(res.headers.get(name), null);
        assert.strictEqual(await res.text(), '');
        assert.strictEqual(res.headers.get('last-modified'), NEW);
        assert.strictEqual(res.headers.get('cache-control'), 'max-age=7200');
      });

      it(`preserves ${name} on a 200 response`, async () => {
        stubBackend({ pageHeaders: { [name]: csp } });
        const res = await handler(makeCtx({ 'if-modified-since': OLD }));
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.headers.get(name), csp);
        assert.ok((await res.text()).includes('<nav>new</nav>'));
      });
    });

    it('returns 200 when the inlined nav is newer than if-modified-since', async () => {
      stubBackend();
      const res = await handler(makeCtx({ 'if-modified-since': OLD }));
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers.get('last-modified'), NEW);
      assert.ok((await res.text()).includes('<nav>new</nav>'));
    });

    it('returns 200 when if-none-match is present', async () => {
      stubBackend();
      const res = await handler(makeCtx({ 'if-modified-since': NEW, 'if-none-match': '"x"' }));
      assert.strictEqual(res.status, 200);
    });

    it('returns 200 when an inline was skipped', async () => {
      stubBackend({ navError: true });
      const res = await handler(makeCtx({ 'if-modified-since': NEW }));
      assert.strictEqual(res.status, 200);
      assert.ok(res.headers.get('x-inline-error'));
    });

    it('returns 200 when the nav returns an HTTP error', async () => {
      stubBackend({ navStatus: 404 });
      const res = await handler(makeCtx({ 'if-modified-since': OLD }));
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers.get('x-inline-error'), null);
    });

    it('returns 200 when the nav has no last-modified', async () => {
      stubBackend({ navLastModified: false });
      const res = await handler(makeCtx({ 'if-modified-since': OLD }));
      assert.strictEqual(res.status, 200);
    });

    it('returns 304 without body encoding headers for a non-HTML response', async () => {
      globalThis.fetch = async () => new Response('{}', {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'content-encoding': 'gzip',
          'content-length': '10',
          'last-modified': OLD,
        },
      });
      const res = await handler(makeCtx({ 'if-modified-since': NEW }));
      assert.strictEqual(res.status, 304);
      assert.strictEqual(res.headers.get('content-length'), null);
      assert.strictEqual(res.headers.get('content-encoding'), null);
      assert.strictEqual(res.headers.get('last-modified'), OLD);
    });

    it('returns 304 against the merged date when only fragments are inlined', async () => {
      globalThis.fetch = async (url) => {
        if (url.toString().endsWith('/fragments/promo.plain.html')) {
          return new Response('<p>promo</p>', {
            status: 200,
            headers: { 'content-type': 'text/html', 'last-modified': NEW },
          });
        }
        return new Response('<main>\n  <p><a href="/fragments/promo">promo</a></p>\n</main>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'last-modified': OLD },
        });
      };
      const makeFragmentCtx = (ims) => {
        const ctx = makeCtx({ 'if-modified-since': ims }, { inlineNav: false });
        ctx.config.inlineFragments = { paths: ['/fragments/'] };
        return ctx;
      };
      const notModified = await handler(makeFragmentCtx(NEW));
      assert.strictEqual(notModified.status, 304);
      assert.strictEqual(notModified.headers.get('last-modified'), NEW);
      const modified = await handler(makeFragmentCtx(OLD));
      assert.strictEqual(modified.status, 200);
    });

    it('returns 200 when a fragment returns an HTTP error', async () => {
      globalThis.fetch = async (url) => {
        if (url.toString().endsWith('/fragments/promo.plain.html')) {
          return new Response('Not Found', { status: 404 });
        }
        return new Response('<main>\n  <p><a href="/fragments/promo">promo</a></p>\n</main>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'last-modified': OLD },
        });
      };
      const ctx = makeCtx({ 'if-modified-since': OLD }, { inlineNav: false });
      ctx.config.inlineFragments = { paths: ['/fragments/'] };
      const res = await handler(ctx);
      assert.strictEqual(res.status, 200);
    });

    ['not a date', '2099-01-01'].forEach((ims) => {
      it(`returns 200 for an invalid if-modified-since date (${ims})`, async () => {
        stubBackend();
        const res = await handler(makeCtx({ 'if-modified-since': ims }));
        assert.strictEqual(res.status, 200);
      });
    });

    it('returns 200 when the response has no last-modified', async () => {
      stubBackend({ lastModified: false });
      const ctx = makeCtx({ 'if-modified-since': NEW });
      const res = await handler(ctx);
      assert.strictEqual(res.status, 200);
      assert.strictEqual(ctx.attributes.inlineDateUnknown, undefined);
    });

    it('returns 304 with x-robots-tag for a pipeline page', async () => {
      globalThis.fetch = async (url) => {
        if (url.toString().endsWith('/nav.plain.html')) {
          return new Response('<nav>new</nav>', {
            status: 200,
            headers: { 'content-type': 'text/html', 'last-modified': NEW },
          });
        }
        return new Response('<meta name="nav" content="/nav">\n<header></header>', {
          status: 200,
          headers: { 'content-type': 'text/html', 'last-modified': OLD },
        });
      };
      const ctx = makeCtx({ 'if-modified-since': NEW });
      ctx.config.origin = 'pipeline-cloudflare.adobecommerce.live';
      ctx.env.PRODUCT_PIPELINE_TOKEN = Promise.resolve('tok');
      const res = await handler(ctx);
      assert.strictEqual(res.status, 304);
      assert.strictEqual(res.headers.get('x-robots-tag'), 'noindex, nofollow');
    });
  });
});
