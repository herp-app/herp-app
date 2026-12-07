/**
 * @file Stands in for a CSS Module in the specs: every class name is the key itself, so a spec can
 * find an element by its class without the build's scoped names.
 */
module.exports = new Proxy({}, { get: (_target, key) => (key === '__esModule' ? false : String(key)) });
