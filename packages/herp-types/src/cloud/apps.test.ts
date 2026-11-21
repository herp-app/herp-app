import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CLOUD_RESERVED_APP_PREFIXES, cloudAppPrefixOf, isCloudAppPrefix } from './index.js';

/**
 * @file The rules for the prefix of an app's public api (`<slug>.cloud.herp.app/<prefix>/…`), which
 * core and relay share: a short DNS-like name, never a reserved one, and never starting with `_`,
 * which stays free for herp's own paths.
 */

describe('cloud app prefixes', () => {
    it('takes short names of lowercase letters, digits and inner hyphens', () => {
        for (const prefix of ['shop', 'mcp', 'b2b-orders', 'v2', 'a']) {
            assert.equal(isCloudAppPrefix(prefix), true, prefix);
        }
    });

    it("refuses herp's own namespace, the reserved names and malformed ones", () => {
        for (const prefix of ['_herp', '_status', 'api', 'apps', '.well-known', 'admin', 'login', 'documentation', 'internal', 'healthz', 'readyz', 'Shop', 'shop-', '-shop', 'sh op', 'sh/op', '', 'x'.repeat(33)]) {
            assert.equal(isCloudAppPrefix(prefix), false, prefix);
        }
        assert.ok(CLOUD_RESERVED_APP_PREFIXES.includes('api'));
        assert.ok(CLOUD_RESERVED_APP_PREFIXES.includes('apps'));
    });

    it('reads the first segment of a path', () => {
        assert.deepEqual(cloudAppPrefixOf('/shop/orders/42'), { prefix: 'shop', rest: '/orders/42' });
        assert.deepEqual(cloudAppPrefixOf('/shop'), { prefix: 'shop', rest: '' });
        assert.deepEqual(cloudAppPrefixOf('/shop/'), { prefix: 'shop', rest: '/' });
        assert.equal(cloudAppPrefixOf('/'), undefined);
        assert.equal(cloudAppPrefixOf('shop/orders'), undefined);
    });
});
