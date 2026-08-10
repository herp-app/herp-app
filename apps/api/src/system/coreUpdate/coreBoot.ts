import * as Path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);

/**
 * Where the core's own package may lie, in probing order.
 *
 * In the image the app root is the build output itself (`/usr/src/app`), two levels above this
 * file, and the build writes `manifest.yml`, `releases/` and `migrations/` there. In dev the
 * layout has an extra `src/` between, so the package.json fallback sits three levels up, at
 * `apps/api/`.
 */
export const CORE_APP_ROOTS = [
    Path.join(__dirname, '..', '..'),
    Path.join(__dirname, '..', '..', '..'),
];

/**
 * Whether this process is an update candidate — the new image booted next to the old core to
 * prove itself and run its migrations, never to serve.
 *
 * A candidate must not: stamp `_herp_meta` (the old core is still what runs), close the update
 * journal (it IS the run), arm discovery timers, or boot-sweep candidate containers (it would
 * remove itself). The old core sets this env when it starts the candidate.
 */
export const isUpdateCandidateBoot = (): boolean => process.env.HERP_BOOT_MODE === 'update-candidate';

/** The candidate container's fixed name — reserved the way `<alias>-next` is for services. */
export const CORE_CANDIDATE_CONTAINER = 'herp-core-next';

/** The one-shot updater container's fixed name. */
export const CORE_UPDATER_CONTAINER = 'herp-updater';
