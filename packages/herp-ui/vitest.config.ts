import { defineConfig } from "vitest/config";

/**
 * @file Vitest config of herp-ui (`pnpm --filter herp-ui test`). Its own file on purpose: Vitest
 * prefers `vitest.config.ts` over `vite.config.ts`, whose dev mode roots at `gallery/` and would
 * hide `src/` from the test run. Specs (`*.spec.ts` / `*.spec.tsx` under `src/`) sit next to their
 * source and run in Node; a component spec opts into a DOM with a first-line
 * `// @vitest-environment jsdom` (jsdom is the peer Vitest resolves in this workspace) and renders
 * with react-dom and `React.act`.
 *
 * CSS Modules are compiled by Vite (so a broken module or a wrong `composes` fails the test) and
 * keep their plain local names (`styles.control === "control"`), so specs can assert on class
 * names. Plain stylesheets (`styles.css`, `tokens.css`) load as empty strings.
 */

export default defineConfig({
    test: {
        environment: "node",
        include: ["src/**/*.spec.ts", "src/**/*.spec.tsx"],
        css: {
            include: [/\.module\.css$/],
            modules: { classNameStrategy: "non-scoped" },
        },
    },
});
