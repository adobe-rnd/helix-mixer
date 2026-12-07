/*
 * Copyright 2024 Adobe. All rights reserved.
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
import {
  resolveConfig, getConfigFetchInit, CONFIG_CACHE_TTL, CONFIG_NOT_FOUND_CACHE_TTL,
} from '../src/config.js';

// Minimal stand-in for the Fastly Compute `CacheOverride` global
class MockCacheOverride {
  constructor(mode, opts) {
    this.mode = mode;
    this.opts = opts;
  }
}

// Store original fetch to restore later
const originalFetch = globalThis.fetch;

// Mock fetch responses for different configurations
const mockConfigs = {
  'main--catalog-service-feed--aemsites': {
    public: {
      patterns: {
        base: {
          storeViewCode: 'default',
          storeCode: 'main',
        },
        '/products/{{urlKey}}': {
          pageType: 'product',
        },
      },
      mixerConfig: {
        patterns: {
          '/store1/*': 'adobe_productbus',
          '/store2/*': 'adobe_productbus',
          '/store3/*': 'adobe_productbus',
          '/store4/*': 'adobe_productbus',
          '/Store5/*': 'adobe_productbus',
          '/store5/*': 'adobe_productbus',
        },
        backends: {
          adobe_productbus: {
            origin: 'pipeline-cloudflare.adobecommerce.live',
            pathPrefix: '/aemsites/catalog-service-feed/main/',
          },
        },
      },
    },
  },
  'main--helix-test-product-bus--dylandepass': {
    public: {
      mixerConfig: {
        patterns: {
          '/en/us/products/fragments/*': 'adobe_edge',
          '/en/us/products/*': 'adobe_productbus',
        },
        backends: {
          adobe_edge: {
            origin: 'main--helix-test-product-bus--dylandepass.aem.live',
          },
          adobe_productbus: {
            origin: 'pipeline-cloudflare.adobecommerce.live',
            pathPrefix: '/dylandepass/helix-test-product-bus/main/',
          },
        },
      },
    },
  },
  'main--shop-cart--aemsites': {
    public: {
      mixerConfig: {
        patterns: {
          '/us/en_us/products/fragments/*': 'adobe_edge',
          '/us/en_us/products/*': 'adobe_productbus',
          '/nav.plain.html': 'adobe_edge__nav',
          '/footer.plain.html': 'adobe_edge__footer',
          '/customer/section/load/*': 'uat',
          '/us/en_us/customer/section/load/*': 'uat',
          '/graphql': 'uat',
          '/us/en_us/checkout/cart/': 'uat',
          '/us/en_us/shop/*': 'uat',
        },
        backends: {
          adobe_edge: {
            origin: 'cart--shop-cart--aemsites.aem.live',
          },
          adobe_edge__nav: {
            origin: 'cart--shop-cart--aemsites.aem.live',
            pathPrefix: '/us/en_us/nav/',
          },
          adobe_edge__footer: {
            origin: 'cart--shop-cart--aemsites.aem.live',
            pathPrefix: '/us/en_us/footer/',
          },
          adobe_productbus: {
            origin: 'pipeline-cloudflare.adobecommerce.live',
            pathPrefix: '/aemsites/shop/main/',
          },
          uat: {
            origin: 'uat.shop.com',
          },
        },
      },
    },
  },
  'dev-pdp--adobe-edge-stage--retailer': {
    public: {
      mixerConfig: {
        patterns: {
          '': 'adobe_edge',
          '/': 'adobe_edge',
          '/**/media_[0-9a-f]{40,}[/a-zA-Z0-9_-]*\\.[0-9a-z]+': 'adobe_edge',
          '/aem/**': 'adobe_edge',
          '/scripts/**': 'adobe_edge',
          '/styles/**': 'adobe_edge',
          '/blocks/**': 'adobe_edge',
          '/fonts/**': 'adobe_edge',
          '/icons/**': 'adobe_edge',
          '/images/**': 'adobe_edge',
          '/plugins/**': 'adobe_edge',
          '/ca': 'adobe_edge',
          '/ca/': 'adobe_edge',
          '/ca/nav': 'adobe_edge',
          '/ca/footer': 'adobe_edge',
          '/uk': 'adobe_edge',
          '/uk/': 'adobe_edge',
          '/uk/nav': 'adobe_edge',
          '/uk/footer': 'adobe_edge',
          '/ceiling/**': 'adobe_edge',
          '/floor/**': 'adobe_edge',
          '/furniture/**': 'adobe_edge',
          '/outdoor/**': 'adobe_edge',
          '/s/**': 'similarai',
        },
        backends: {
          adobe_edge: {
            origin: 'dev-pdp--adobe-edge-stage--retailer.aem.live',
          },
          similarai: {
            origin: 'retailer.page.similar.ai',
          },
          adobe_commerce_prod: {
            origin: 'c.drct5h2g466l4.2.dev.ent.magento.cloud',
          },
          default: {
            origin: 'c.drct5h2g466l4.2.dev.ent.magento.cloud',
          },
        },
      },
    },
  },
  'test--site--org': {
    public: {
      mixerConfig: {
        patterns: { '/test': 'backend1', '/test/*': 'backend1' },
        backends: {
          backend1: {
            origin: 'https://example.com/base/path',
            pathPrefix: '/backend/path',
          },
        },
      },
    },
  },
  'main--storefront--exampleorg': {
    public: {
      mixerConfig: {
        patterns: {
          '/us/en_us/products/*': 'adobe_productbus',
        },
        backends: {
          adobe_edge: {
            origin: 'main--storefront--exampleorg.aem.live',
          },
          adobe_productbus: {
            origin: 'pipeline-cloudflare.adobecommerce.live',
            pathPrefix: '/exampleorg/storefront/main/',
            originOverrides: {
              'uat.example.com': {
                headers: {
                  'x-env': 'stage',
                },
              },
              '*.example.com': {
                headers: {
                  'x-env': 'wildcard',
                },
              },
              '*--storefront--exampleorg.aem.network': {
                headers: {
                  'x-env': 'ci',
                },
              },
            },
          },
        },
      },
    },
  },
  'main--productbus-test--maxakuru': {
    public: {
      mixerConfig: {
        patterns: {
          '/products/*': 'adobe_productbus',
          '/products/operations-log': 'adobe_productbus_api',
        },
        backends: {
          adobe_edge: {
            origin: 'main--productbus-test--maxakuru.aem.live',
          },
          adobe_productbus: {
            origin: 'pipeline-cloudflare.adobecommerce.live',
            pathPrefix: '/maxakuru/productbus-test/main/',
          },
          adobe_productbus_api: {
            origin: 'https://api.adobecommerce.live',
            path: '/maxakuru/productbus-test/operations-log',
          },
          default: {
            origin: 'https://aem-prod.k24dhxxpqt72a.dummycachetest.com.c.k24dhxxpqt72a.ent.magento.cloud',
          },
        },
      },
    },
  },
};

// Setup mock fetch function
function setupMockFetch() {
  globalThis.fetch = async (url) => {
    // Parse config service URL: https://config.aem.page/main--{site}--{org}/config.json?scope=public
    const match = url.match(/config\.aem\.page\/main--([^/]+)--([^/]+)\/config\.json/);
    if (match) {
      const [, site, org] = match;
      // Find config that matches site--org (any ref)
      const configKey = Object.keys(mockConfigs).find((key) => key.endsWith(`--${site}--${org}`));
      const config = configKey ? mockConfigs[configKey] : null;
      if (config) {
        return {
          ok: true,
          status: 200,
          headers: new Map([['content-type', 'application/json']]),
          json: async () => config,
        };
      }
    }
    return {
      ok: false,
      status: 404,
      statusText: 'Not Found',
      headers: new Map([['content-type', 'text/plain']]),
    };
  };
}

function createMockContext(subdomain, pathname, env = {}, headers = {}) {
  return {
    url: new URL(`https://${subdomain}.aem.network${pathname}`),
    info: {
      subdomain,
      headers,
      method: 'GET',
    },
    env: {
      DEV: 'false',
      HLX_CONFIG_SERVICE_TOKEN: 'test-token',
      ...env,
    },
    log: {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
    },
    storage: {
      get: async () => null,
    },
  };
}

describe('Configuration Pattern Tests with Code Execution', () => {
  // Setup and teardown for fetch mocking
  beforeEach(() => {
    setupMockFetch();
  });

  afterEach(() => {
    // Restore original fetch if it existed
    if (originalFetch) {
      globalThis.fetch = originalFetch;
    }
  });

  describe('Pattern Matching and Backend Resolution', () => {
    it('should resolve multi-store configurations with correct backend', async () => {
      const ctx = createMockContext('main--catalog-service-feed--aemsites', '/store1/product-123');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.org, 'aemsites');
      assert.strictEqual(config.site, 'catalog-service-feed');
      assert.strictEqual(config.ref, 'main');
      assert.strictEqual(config.pattern, '/store1/*');
      assert.strictEqual(config.origin, 'pipeline-cloudflare.adobecommerce.live');
      assert.strictEqual(config.pathname, '/aemsites/catalog-service-feed/main/store1/product-123');
    });

    it('should match more specific patterns over generic ones', async () => {
      const ctx = createMockContext('main--helix-test-product-bus--dylandepass', '/en/us/products/fragments/header');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/en/us/products/fragments/*');
      assert.strictEqual(config.origin, 'main--helix-test-product-bus--dylandepass.aem.live');
      assert.strictEqual(config.pathname, '/en/us/products/fragments/header');
    });

    it('should handle backend variants with suffixes correctly', async () => {
      const ctx = createMockContext('main--shop-cart--aemsites', '/nav.plain.html');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/nav.plain.html');
      assert.strictEqual(config.origin, 'cart--shop-cart--aemsites.aem.live');
      assert.strictEqual(config.pathname, '/us/en_us/nav/nav.plain.html');
    });

    it('should handle empty path patterns', async () => {
      const ctx = createMockContext('dev-pdp--adobe-edge-stage--retailer', '/');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/');
      assert.strictEqual(config.origin, 'dev-pdp--adobe-edge-stage--retailer.aem.live');
    });

    it('should use default backend when pattern not matched', async () => {
      const ctx = createMockContext('main--productbus-test--maxakuru', '/unknown/path');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, undefined);
      // The origin gets parsed and https:// is removed
      assert.strictEqual(config.origin, 'aem-prod.k24dhxxpqt72a.dummycachetest.com.c.k24dhxxpqt72a.ent.magento.cloud');
    });
  });

  describe('Protocol and Path Handling', () => {
    it('should extract protocol from origin URL', async () => {
      const ctx = createMockContext('main--productbus-test--maxakuru', '/products/test');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/products/*');
      assert.strictEqual(config.protocol, 'https');
      assert.strictEqual(config.pathname, '/maxakuru/productbus-test/main/products/test');
    });

    it('should handle origins with embedded paths', async () => {
      const mockCtx = createMockContext('test--site--org', '/test');
      const config = await resolveConfig(mockCtx);

      assert.strictEqual(config.origin, 'example.com');
      // Backend path takes precedence, so we get /backend/path not /base/path
      assert.strictEqual(config.pathname, '/backend/path/test');
    });

    it('should prioritize backend path over origin path', async () => {
      // This test uses the same config as above - backend.path overrides origin path
      const mockCtx = createMockContext('test--site--org', '/test/subpath');
      const config = await resolveConfig(mockCtx);

      assert.strictEqual(config.origin, 'example.com');
      assert.strictEqual(config.pathname, '/backend/path/test/subpath');
    });

    it('should handle complete path', async () => {
      const mockCtx = createMockContext('main--productbus-test--maxakuru', '/products/operations-log');
      const config = await resolveConfig(mockCtx);

      assert.strictEqual(config.pattern, '/products/operations-log');
      assert.strictEqual(config.origin, 'api.adobecommerce.live');
      assert.strictEqual(config.pathname, '/maxakuru/productbus-test/operations-log');
    });
  });

  describe('Complex Pattern Matching', () => {
    it('should match script patterns', async () => {
      // The complex regex pattern for media files doesn't work with globToRegExp
      // Testing a simpler pattern instead
      const ctx = createMockContext('dev-pdp--adobe-edge-stage--retailer', '/scripts/main.js');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/scripts/**');
      assert.strictEqual(config.origin, 'dev-pdp--adobe-edge-stage--retailer.aem.live');
    });

    it('should match country-specific routes', async () => {
      const ctx = createMockContext('dev-pdp--adobe-edge-stage--retailer', '/ca/nav');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/ca/nav');
      assert.strictEqual(config.origin, 'dev-pdp--adobe-edge-stage--retailer.aem.live');
    });

    it('should match commerce category patterns', async () => {
      const ctx = createMockContext('dev-pdp--adobe-edge-stage--retailer', '/furniture/chairs/modern');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/furniture/**');
      assert.strictEqual(config.origin, 'dev-pdp--adobe-edge-stage--retailer.aem.live');
    });

    it('should match third-party service patterns', async () => {
      const ctx = createMockContext('dev-pdp--adobe-edge-stage--retailer', '/s/analytics/data');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/s/**');
      assert.strictEqual(config.origin, 'retailer.page.similar.ai');
    });
  });

  describe('E-commerce Route Handling', () => {
    it('should handle GraphQL endpoint routing', async () => {
      const ctx = createMockContext('main--shop-cart--aemsites', '/graphql');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/graphql');
      assert.strictEqual(config.origin, 'uat.shop.com');
      assert.strictEqual(config.pathname, '/graphql');
    });

    it('should handle shopping cart routes', async () => {
      const ctx = createMockContext('main--shop-cart--aemsites', '/us/en_us/checkout/cart/');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/us/en_us/checkout/cart/');
      assert.strictEqual(config.origin, 'uat.shop.com');
    });

    it('should handle customer section load', async () => {
      const ctx = createMockContext('main--shop-cart--aemsites', '/us/en_us/customer/section/load/12345');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/us/en_us/customer/section/load/*');
      assert.strictEqual(config.origin, 'uat.shop.com');
    });
  });

  describe('Optional routing configuration', () => {
    const siteKey = 'dev--optional-routing--org';

    beforeEach(() => {
      mockConfigs[siteKey] = { public: { mixerConfig: {} } };
    });

    afterEach(() => {
      delete mockConfigs[siteKey];
    });

    const validConfigs = [
      ['empty config', {}],
      ['nav only', { inlineNav: true }],
      ['footer only', { inlineFooter: true }],
      ['nav and footer', { inlineNav: true, inlineFooter: true }],
      ['fragments only', { inlineFragments: { paths: ['/fragments/'] } }],
      ['patterns only', { patterns: {} }],
      ['backends only', { backends: {} }],
      ['explicit empty maps', { patterns: {}, backends: {} }],
    ];

    validConfigs.forEach(([name, mixerConfig]) => {
      it(`should default to EDS with ${name}`, async () => {
        mockConfigs[siteKey].public.mixerConfig = mixerConfig;
        const config = await resolveConfig(createMockContext(siteKey, '/test'));

        assert.strictEqual(config.origin, `${siteKey}.aem.live`);
        assert.strictEqual(config.protocol, 'https');
        assert.strictEqual(config.pathname, '/test');
        assert.strictEqual(config.pattern, undefined);
        assert.deepStrictEqual(config.patterns, {});
        assert.deepStrictEqual(config.backends, {
          default: { origin: `https://${siteKey}.aem.live` },
        });
        assert.strictEqual(config.inlineNav, mixerConfig.inlineNav);
        assert.strictEqual(config.inlineFooter, mixerConfig.inlineFooter);
        assert.deepStrictEqual(config.inlineFragments, mixerConfig.inlineFragments);
      });
    });

    it('should preserve a custom default backend without patterns', async () => {
      mockConfigs[siteKey].public.mixerConfig = {
        inlineNav: true,
        backends: { default: { origin: 'custom.example.com', pathPrefix: '/base' } },
      };
      const config = await resolveConfig(createMockContext(siteKey, '/test'));

      assert.deepStrictEqual(config.patterns, {});
      assert.strictEqual(config.origin, 'custom.example.com');
      assert.strictEqual(config.pathname, '/base/test');
      assert.strictEqual(config.inlineNav, true);
    });

    it('should preserve patterns and fall back to EDS without backends', async () => {
      mockConfigs[siteKey].public.mixerConfig = {
        patterns: { '/test/*': 'custom' },
        inlineFooter: true,
      };
      const config = await resolveConfig(createMockContext(siteKey, '/test/page'));

      assert.deepStrictEqual(config.patterns, { '/test/*': 'custom' });
      assert.strictEqual(config.pattern, '/test/*');
      assert.strictEqual(config.origin, `${siteKey}.aem.live`);
      assert.deepStrictEqual(config.backends, {
        custom: { origin: `https://${siteKey}.aem.live` },
      });
      assert.strictEqual(config.inlineFooter, true);
    });

    it('should route content images without routing maps', async () => {
      mockConfigs[siteKey].public.mixerConfig = { inlineNav: true, inlineFooter: true };
      const path = '/content-images/media_test.jpg';
      const config = await resolveConfig(createMockContext(siteKey, path));

      assert.strictEqual(config.origin, `${siteKey}.aem.live`);
      assert.strictEqual(config.pathname, path);
      assert.strictEqual(config.pattern, '**/content-images/media_*');
      assert.deepStrictEqual(config.backends, {
        __adobe_edge_content_images: { origin: `${siteKey}.aem.live` },
      });
    });

    // These values are outside the documented schema but were historically accepted.
    [[], ['backend'], true, 1, 'invalid'].forEach((patterns) => {
      it(`should preserve previously accepted patterns: ${JSON.stringify(patterns)}`, async () => {
        mockConfigs[siteKey].public.mixerConfig = {
          patterns,
          backends: { default: { origin: 'custom.example.com' } },
        };
        const config = await resolveConfig(createMockContext(siteKey, '/test'));

        assert.strictEqual(config.patterns, patterns);
        assert.strictEqual(config.origin, 'custom.example.com');
        assert.strictEqual(config.pathname, '/test');
      });
    });

    it('should preserve fallback routing with an empty backend array', async () => {
      mockConfigs[siteKey].public.mixerConfig = { patterns: {}, backends: [] };
      const config = await resolveConfig(createMockContext(siteKey, '/test'));

      assert.ok(Array.isArray(config.backends));
      assert.strictEqual(config.origin, `${siteKey}.aem.live`);
    });

    it('should preserve numeric backend identifiers with a backend array', async () => {
      mockConfigs[siteKey].public.mixerConfig = {
        patterns: { '/test': '0' },
        backends: [{ origin: 'custom.example.com', pathPrefix: '/base' }],
      };
      const config = await resolveConfig(createMockContext(siteKey, '/test'));

      assert.ok(Array.isArray(config.backends));
      assert.strictEqual(config.pattern, '/test');
      assert.strictEqual(config.origin, 'custom.example.com');
      assert.strictEqual(config.pathname, '/base/test');
    });

    [null, false, 0, ''].forEach((value) => {
      ['patterns', 'backends'].forEach((field) => {
        [true, false].forEach((includeOtherMap) => {
          it(`should preserve the error for ${field}: ${JSON.stringify(value)}, other map present: ${includeOtherMap}`, async () => {
            mockConfigs[siteKey].public.mixerConfig = {
              ...(includeOtherMap ? { patterns: {}, backends: {} } : {}),
              [field]: value,
            };
            await assert.rejects(resolveConfig(createMockContext(siteKey, '/test')), (error) => {
              assert.strictEqual(error.response.status, 400);
              assert.strictEqual(error.message, 'invalid config object');
              assert.strictEqual(error.response.headers.get('x-error'), 'invalid config object');
              return true;
            });
          });
        });
      });
    });

    [[], 'invalid', 1, true].forEach((value) => {
      it(`should reject a non-object mixerConfig: ${JSON.stringify(value)}`, async () => {
        mockConfigs[siteKey].public.mixerConfig = value;
        await assert.rejects(resolveConfig(createMockContext(siteKey, '/test')), (error) => {
          assert.strictEqual(error.response.status, 400);
          assert.strictEqual(error.message, 'invalid config object');
          return true;
        });
      });
    });

    it('should preserve the error for null backend entries', async () => {
      mockConfigs[siteKey].public.mixerConfig = { patterns: {}, backends: { default: null } };
      await assert.rejects(resolveConfig(createMockContext(siteKey, '/test')), (error) => {
        const message = "Cannot read properties of null (reading 'origin')";
        assert.strictEqual(error.response.status, 400);
        assert.strictEqual(error.message, message);
        assert.strictEqual(error.response.headers.get('x-error'), message);
        return true;
      });
    });
  });

  describe('Error Handling and Edge Cases', () => {
    it('should handle missing configuration gracefully', async () => {
      const ctx = createMockContext('main--notfound--notfound', '/test');
      const config = await resolveConfig(ctx);

      // Should get a minimal config with fallback backend
      assert.ok(config);
      assert.strictEqual(config.pattern, undefined);
      // Fallback origin doesn't have https:// prefix
      assert.strictEqual(config.origin, 'main--notfound--notfound.aem.live');
    });

    it('should throw error for missing org', async () => {
      const ctx = createMockContext('main--site', '/test'); // Missing org part

      try {
        await resolveConfig(ctx);
        assert.fail('Should have thrown error');
      } catch (error) {
        assert.strictEqual(error.response.status, 404);
        assert.ok(error.message.includes('missing org'));
      }
    });

    it('should throw error for missing site', async () => {
      const ctx = createMockContext('main', '/test'); // Missing site and org - will throw 'missing org' first

      try {
        await resolveConfig(ctx);
        assert.fail('Should have thrown error');
      } catch (error) {
        assert.strictEqual(error.response.status, 404);
        // When both site and org are missing, it throws 'missing org' first
        assert.ok(error.message.includes('missing org'));
      }
    });

    it('should handle invalid config structure', async () => {
      // Add a separate invalid config
      mockConfigs['invalid--config--org'] = {
        public: {
          mixerConfig: {
            patterns: { '/test': 123 }, // Invalid: pattern value should be string
            backends: {},
          },
        },
      };

      // Re-setup mock to include new config
      setupMockFetch();

      const ctx = createMockContext('invalid--config--org', '/test');

      try {
        await resolveConfig(ctx);
        assert.fail('Should have thrown error');
      } catch (error) {
        assert.strictEqual(error.response.status, 400);
        assert.ok(error.message.includes('invalid pattern'));
      }

      // Clean up
      delete mockConfigs['invalid--config--org'];
    });

    it('should handle invalid inline config structure', async () => {
      mockConfigs['inline-invalid--config--org'] = {
        public: {
          mixerConfig: {
            patterns: { '/test': 'backend1' },
            backends: {
              backend1: { origin: 'example.com' },
            },
            inlineFragments: {
              paths: ['/fragments/', 123],
            },
          },
        },
      };

      setupMockFetch();

      const ctx = createMockContext('inline-invalid--config--org', '/test');

      try {
        await resolveConfig(ctx);
        assert.fail('Should have thrown error');
      } catch (error) {
        assert.strictEqual(error.response.status, 400);
        assert.ok(error.message.includes('invalid inlineFragments config'));
      }

      delete mockConfigs['inline-invalid--config--org'];
    });

    it('should handle backends with missing origin', async () => {
      // Add a separate invalid config
      mockConfigs['noorigin--config--org'] = {
        public: {
          mixerConfig: {
            patterns: { '/test': 'backend1' },
            backends: {
              backend1: {}, // Missing origin
            },
          },
        },
      };

      // Re-setup mock to include new config
      setupMockFetch();

      const ctx = createMockContext('noorigin--config--org', '/test');

      try {
        await resolveConfig(ctx);
        assert.fail('Should have thrown error');
      } catch (error) {
        assert.strictEqual(error.response.status, 400);
        assert.ok(error.message.includes('invalid backend'));
      }

      // Clean up
      delete mockConfigs['noorigin--config--org'];
    });
  });

  describe('DEV Mode Configuration', () => {
    it('should use environment variables in DEV mode', async () => {
      // Add config for DEV mode testing
      mockConfigs['feature--devsite--devorg'] = {
        public: {
          mixerConfig: {
            patterns: {},
            backends: {},
          },
        },
      };

      // Re-setup mock to include new config
      setupMockFetch();

      const ctx = createMockContext('ignored--subdomain--parts', '/test', {
        DEV: Promise.resolve('true'),
        REF: Promise.resolve('feature'),
        SITE: Promise.resolve('devsite'),
        ORG: Promise.resolve('devorg'),
      });

      const config = await resolveConfig(ctx);
      assert.strictEqual(config.ref, 'feature');
      assert.strictEqual(config.site, 'devsite');
      assert.strictEqual(config.org, 'devorg');
    });
  });

  describe('Inline Configuration', () => {
    it('should preserve inline paths from mixerConfig', async () => {
      mockConfigs['inline--config--org'] = {
        public: {
          mixerConfig: {
            patterns: { '/test': 'backend1' },
            backends: {
              backend1: { origin: 'example.com' },
            },
            inlineFragments: {
              paths: ['/fragments/', '/blocks/'],
            },
          },
        },
      };

      setupMockFetch();

      const ctx = createMockContext('inline--config--org', '/test');
      const config = await resolveConfig(ctx);

      assert.deepStrictEqual(config.inlineFragments, {
        paths: ['/fragments/', '/blocks/'],
      });

      delete mockConfigs['inline--config--org'];
    });

    it('should accept inlineFragments with no paths property', async () => {
      mockConfigs['inline-nopaths--config--org'] = {
        public: {
          mixerConfig: {
            patterns: { '/test': 'backend1' },
            backends: {
              backend1: { origin: 'example.com' },
            },
            inlineFragments: {},
          },
        },
      };

      setupMockFetch();

      const ctx = createMockContext('inline-nopaths--config--org', '/test');
      const config = await resolveConfig(ctx);

      assert.deepStrictEqual(config.inlineFragments, {});

      delete mockConfigs['inline-nopaths--config--org'];
    });
  });

  describe('Pattern Priority and Sorting', () => {
    it('should prioritize longer patterns over shorter ones', async () => {
      // Add test config with different pattern lengths
      mockConfigs['test--site--org'] = {
        public: {
          mixerConfig: {
            patterns: {
              '/products/*': 'backend1',
              '/products/category/*': 'backend2',
              '/products/category/item': 'backend3',
            },
            backends: {
              backend1: { origin: 'backend1.com' },
              backend2: { origin: 'backend2.com' },
              backend3: { origin: 'backend3.com' },
            },
          },
        },
      };

      // Re-setup mock to include new config
      setupMockFetch();

      const ctx = createMockContext('test--site--org', '/products/category/item');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/products/category/item');
      assert.strictEqual(config.origin, 'backend3.com');
    });
  });

  describe('Wildcard Pattern Variations', () => {
    it('should handle single asterisk wildcards', async () => {
      const ctx = createMockContext('main--catalog-service-feed--aemsites', '/store5/product');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/store5/*');
      assert.strictEqual(config.origin, 'pipeline-cloudflare.adobecommerce.live');
    });

    it('should handle double asterisk wildcards', async () => {
      const ctx = createMockContext('dev-pdp--adobe-edge-stage--retailer', '/scripts/lib/utils/helper.js');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/scripts/**');
      assert.strictEqual(config.origin, 'dev-pdp--adobe-edge-stage--retailer.aem.live');
    });
  });

  describe('Backend Path Manipulation', () => {
    it('should handle trailing slashes in backend paths', async () => {
      // Add test config with trailing slash
      mockConfigs['test--site--org'] = {
        public: {
          mixerConfig: {
            patterns: { '/test': 'backend1' },
            backends: {
              backend1: {
                origin: 'example.com',
                pathPrefix: '/base/path/', // Trailing slash
              },
            },
          },
        },
      };

      // Re-setup mock to include new config
      setupMockFetch();

      const ctx = createMockContext('test--site--org', '/test');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pathname, '/base/path/test');
    });

    it('should handle leading slashes in backend paths', async () => {
      // Add test config without leading slash
      mockConfigs['test--site--org'] = {
        public: {
          mixerConfig: {
            patterns: { '/test': 'backend1' },
            backends: {
              backend1: {
                origin: 'example.com',
                pathPrefix: 'base/path', // No leading slash
              },
            },
          },
        },
      };

      // Re-setup mock to include new config
      setupMockFetch();

      const ctx = createMockContext('test--site--org', '/test');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pathname, '/base/path/test');
    });
  });

  describe('Origin Overrides', () => {
    it('applies override headers when the incoming origin matches (x-forwarded-host)', async () => {
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { 'x-forwarded-host': 'uat.example.com' },
      );
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '/us/en_us/products/*');
      assert.strictEqual(config.origin, 'pipeline-cloudflare.adobecommerce.live');
      assert.deepStrictEqual(config.backend.headers, { 'x-env': 'stage' });
    });

    it('uses the first value when x-forwarded-host has multiple values', async () => {
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { 'x-forwarded-host': 'uat.example.com, internal-lb.example.net' },
      );
      const config = await resolveConfig(ctx);

      assert.deepStrictEqual(config.backend.headers, { 'x-env': 'stage' });
    });

    it('matches the incoming origin case-insensitively', async () => {
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { 'x-forwarded-host': 'UAT.Example.com' },
      );
      const config = await resolveConfig(ctx);

      assert.deepStrictEqual(config.backend.headers, { 'x-env': 'stage' });
    });

    it('falls back to the host header when x-forwarded-host is absent', async () => {
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { host: 'uat.example.com' },
      );
      const config = await resolveConfig(ctx);

      assert.deepStrictEqual(config.backend.headers, { 'x-env': 'stage' });
    });

    it('does not apply override headers when the incoming origin does not match', async () => {
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { 'x-forwarded-host': 'unrelated.other.com' },
      );
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.backend.headers, undefined);
    });

    it('matches a single-label subdomain wildcard', async () => {
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { 'x-forwarded-host': 'www.example.com' },
      );
      const config = await resolveConfig(ctx);

      assert.deepStrictEqual(config.backend.headers, { 'x-env': 'wildcard' });
    });

    it('matches a wildcard segment within an aem.network subdomain', async () => {
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { 'x-forwarded-host': 'dev-pdp--storefront--exampleorg.aem.network' },
      );
      const config = await resolveConfig(ctx);

      assert.deepStrictEqual(config.backend.headers, { 'x-env': 'ci' });
    });

    it('prefers the most specific (longest) matching key', async () => {
      // 'uat.example.com' (exact) should win over '*.example.com' (wildcard)
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { 'x-forwarded-host': 'uat.example.com' },
      );
      const config = await resolveConfig(ctx);

      assert.deepStrictEqual(config.backend.headers, { 'x-env': 'stage' });
    });

    it('does not let a single-label wildcard cross dots', async () => {
      // '*.example.com' must not match a multi-label host
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
        {},
        { 'x-forwarded-host': 'a.b.example.com' },
      );
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.backend.headers, undefined);
    });

    it('does not apply override headers when no origin header is present', async () => {
      const ctx = createMockContext(
        'main--storefront--exampleorg',
        '/us/en_us/products/blender',
      );
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.backend.headers, undefined);
    });
  });

  describe('Content Images Routing', () => {
    it('should automatically route content-images/media_ to aem.live', async () => {
      const ctx = createMockContext('main--site--org', '/en/services/content-images/media_165855a22ff2f69475d72b51b008b10ba21f73364.avif');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '**/content-images/media_*');
      assert.strictEqual(config.origin, 'main--site--org.aem.live');
      // The pathname should remain unchanged with /content-images/ in it
      assert.strictEqual(config.pathname, '/en/services/content-images/media_165855a22ff2f69475d72b51b008b10ba21f73364.avif');
    });

    it('should handle content-images in nested paths', async () => {
      const ctx = createMockContext('main--site--org', '/path/to/product/content-images/media_abc123.jpg');
      const config = await resolveConfig(ctx);

      assert.strictEqual(config.pattern, '**/content-images/media_*');
      assert.strictEqual(config.origin, 'main--site--org.aem.live');
      assert.strictEqual(config.pathname, '/path/to/product/content-images/media_abc123.jpg');
    });
  });
  describe('Config fetch caching', () => {
    afterEach(() => {
      delete globalThis.CacheOverride;
    });

    it('sets cloudflare cache ttl by status and no fastly override outside fastly', () => {
      const init = getConfigFetchInit('tok');
      assert.deepStrictEqual(init.headers, {
        'x-access-token': 'tok',
        'x-backend-type': 'cloudflare',
      });
      assert.deepStrictEqual(init.cf, {
        cacheTtlByStatus: { '200-299': 60, 404: 5, '500-599': 0 },
      });
      assert.strictEqual(init.cacheOverride, undefined);
      assert.strictEqual(CONFIG_CACHE_TTL, 60);
      assert.strictEqual(CONFIG_NOT_FOUND_CACHE_TTL, 5);
      assert.ok(CONFIG_NOT_FOUND_CACHE_TTL < CONFIG_CACHE_TTL);
    });

    it('sets fastly cacheOverride when CacheOverride global exists', () => {
      globalThis.CacheOverride = MockCacheOverride;
      const init = getConfigFetchInit('tok');
      assert.ok(init.cacheOverride instanceof globalThis.CacheOverride);
      assert.strictEqual(init.cacheOverride.mode, 'override');
      assert.strictEqual(init.cacheOverride.opts.ttl, 60);
    });

    it('fastly afterSend shortens 404 ttl and skips caching server errors', () => {
      globalThis.CacheOverride = MockCacheOverride;
      const { afterSend } = getConfigFetchInit('tok').cacheOverride.opts;

      const ok = { status: 200, ttl: 60 };
      assert.strictEqual(afterSend(ok), undefined);
      assert.strictEqual(ok.ttl, 60);

      const notFound = { status: 404, ttl: 60 };
      assert.strictEqual(afterSend(notFound), undefined);
      assert.strictEqual(notFound.ttl, CONFIG_NOT_FOUND_CACHE_TTL);

      assert.deepStrictEqual(afterSend({ status: 503, ttl: 60 }), { cache: false });
    });

    it('passes cache settings to the config service fetch', async () => {
      let captured;
      const mockFetch = globalThis.fetch;
      globalThis.fetch = async (url, init) => {
        captured = init;
        return mockFetch(url, init);
      };
      const ctx = createMockContext('main--site--org', '/');
      await resolveConfig(ctx);
      assert.strictEqual(captured.headers['cache-control'], undefined);
      assert.strictEqual(captured.headers['x-access-token'], 'test-token');
      assert.deepStrictEqual(captured.cf.cacheTtlByStatus['200-299'], 60);
    });
  });
});
