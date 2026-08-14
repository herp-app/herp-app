/**
 * Bundle the web SPA into the api build so one image serves both.
 *
 * The static plugin serves the UI from `build/ui` (see src/api/rest/plugins/static.ts), so the
 * built web app has to land there. Vite builds the SPA into `apps/web/build`; this copies that
 * output to `apps/api/build/ui`. If the web app has not been built yet (a standalone `api` build),
 * it builds it first — under `turbo run build` the web output is already present and only copied.
 * Plain node so it runs anywhere in the build chain.
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as Path from 'node:path';

const apiRoot = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), '..');
const webBuild = Path.resolve(apiRoot, '..', 'web', 'build');
const uiTarget = Path.join(apiRoot, 'build', 'ui');

if (!existsSync(Path.join(webBuild, 'index.html'))) {
    console.log('web SPA not built yet — building it (pnpm --filter web run build)…');
    execSync('pnpm --filter web run build', { stdio: 'inherit', cwd: apiRoot });
}

if (!existsSync(Path.join(webBuild, 'index.html'))) {
    console.error(`web build produced no index.html at ${webBuild} — refusing to bundle an empty UI.`);
    process.exit(1);
}

// Replace build/ui wholesale so an asset removed from the web build never lingers in the image.
rmSync(uiTarget, { recursive: true, force: true });
mkdirSync(uiTarget, { recursive: true });
cpSync(webBuild, uiTarget, { recursive: true });
console.log(`Bundled web SPA into ${Path.relative(apiRoot, uiTarget)}/`);
