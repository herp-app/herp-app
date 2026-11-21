/**
 * @file Stylelint config of the repo (`pnpm lint:css`). It guards the herp-ui CSS conventions:
 * camelCase CSS Module classes, and colours, spacing, font sizes, line heights, letter spacing,
 * radii and shadows only through the `--herp-*` tokens — no hex, no named colours, no rgb()/hsl(),
 * no literal lengths for those properties. Literal 1px borders and 2px outlines stay allowed
 * (border and outline are not listed). Everything else is stylelint-config-standard.
 *
 * Scope is set by the `lint:css` script: herp-ui's `src/` and `gallery/` and the CSS Modules of
 * apps/web. The generated tokens.css is the one place literal values belong, so it is ignored.
 */

/** Units that bypass the spacing, text and radius tokens. */
const LITERAL_LENGTHS = ["px", "rem", "em"];

/** One `var(--herp-…)` reference, optionally a comma separated list of them (layered shadows). */
const HERP_VAR_LIST = /^var\(--herp-[a-z0-9-]+\)(\s*,\s*var\(--herp-[a-z0-9-]+\))*$/;

export default {
    extends: ["stylelint-config-standard"],
    ignoreFiles: [
        "packages/herp-ui/src/tokens/tokens.css",
        "**/lib/**",
        "**/build/**",
        "**/node_modules/**",
    ],
    rules: {
        // CSS Modules are imported as `styles.fieldRoot`, so classes are camelCase, not kebab-case.
        "selector-class-pattern": [
            "^[a-z][a-zA-Z0-9]*$",
            {
                message: (selector) => `Expected class selector "${selector}" to be camelCase (CSS Modules are read as styles.camelCase)`,
            },
        ],

        // Colours only through tokens: var(--herp-color-…).
        "color-no-hex": [true, { message: (hex) => `Unexpected hex colour "${hex}" — use a var(--herp-color-*) token` }],
        "color-named": ["never", { message: (name) => `Unexpected named colour "${name}" — use a var(--herp-color-*) token` }],
        "function-disallowed-list": [
            ["rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color"],
            { message: (name) => `Unexpected colour function "${name}()" — use a var(--herp-color-*) token` },
        ],

        // Spacing, font sizes, line heights, letter spacing and radii only through tokens.
        "declaration-property-unit-disallowed-list": [
            {
                "/^margin/": LITERAL_LENGTHS,
                "/^padding/": LITERAL_LENGTHS,
                "/^(row-|column-)?gap$/": LITERAL_LENGTHS,
                "/^font$/": LITERAL_LENGTHS,
                "/^font-size$/": LITERAL_LENGTHS,
                "/^line-height$/": LITERAL_LENGTHS,
                "/^letter-spacing$/": LITERAL_LENGTHS,
                "/^border(-[a-z]+)*-radius$/": LITERAL_LENGTHS,
            },
            {
                message: (property, unit) => `Unexpected literal "${unit}" in "${property}" — use a var(--herp-space-*), var(--herp-text-*) or var(--herp-radius-*) token`,
            },
        ],

        // Shadows only through the elevation tokens.
        "declaration-property-value-allowed-list": [
            { "box-shadow": ["none", HERP_VAR_LIST] },
            { message: (property, value) => `Unexpected "${property}: ${value}" — use var(--herp-elevation-*) or none` },
        ],

        // Vite resolves imports, and its docs and herp-ui's styles.css write them as plain strings;
        // the standard config's url() notation would only add noise.
        "import-notation": "string",

        // CSS Modules: `composes: base from "./x.module.css"` names camelCase classes, which the
        // standard config's lowercase keyword rule would rewrite into undefined classes.
        "value-keyword-case": ["lower", { ignoreProperties: ["composes"] }],
        "property-no-unknown": [true, { ignoreProperties: ["composes"] }],

        // `:global` stays forbidden: selector-pseudo-class-no-unknown (from the standard config)
        // does not know it and therefore reports it — exactly what the conventions want.
    },
};
