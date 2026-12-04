import type { FastifyInstance } from 'fastify';
import { routeAppList } from './app/list.js';
import { routeAppSettings } from './app/settings.js';
import { routeAppRegistration } from './app/registration.js';
import { routeAppInstall } from './app/install.js';
import { routeAppEmbeddedToken } from './app/embeddedToken.js';
import { routeAppUpdate } from './app/update.js';
import { routeAppIngress } from './app/ingress.js';
import { routeAppSidecars } from './app/sidecars.js';
import { routeAppContainer } from './app/container.js';
import { routeAppTasks } from './app/tasks.js';
import { routeAppDocs } from './app/docs.js';
import { routeAppManaged } from './app/managed.js';
import { routeAppMarketplace } from './app/marketplace.js';
import { routeAppPaletteEntries } from './app/paletteEntries.js';
import { routeAppFeatures } from './app/features.js';

/**
 * @file Entry of the REST routes of installable apps. The routes live in the folder `app/`:
 * - `list.ts`: GET /api/apps, GET and DELETE /api/apps/:id, GET /api/apps/schema
 * - `settings.ts`: GET /api/apps/self/settings, GET and PUT /api/apps/:id/settings
 * - `registration.ts`: POST /api/apps/register
 * - `install.ts`: GET and POST /api/apps/install/:id, POST :id/uninstall, POST :id/reapply-configuration
 * - `features.ts`: GET :id/features/review and POST :id/features (the later activation of features),
 *   and the schema of a choice of features the install and update routes share
 * - `embeddedToken.ts`: POST /api/apps/:appName/embedded-token
 * - `update.ts`: GET /api/apps/updates, GET and POST :id/update, GET :id/update/review, POST :id/update/check
 * - `ingress.ts`: GET and PUT :id/ports, PUT :id/public-api
 * - `sidecars.ts`: PUT :id/sidecars
 * - `container.ts`: POST :id/redeploy, GET :id/container, GET :id/logs, GET :id/health, POST :id/start, stop and restart
 * - `tasks.ts`: GET and POST :id/task/:taskName
 * - `docs.ts`: GET :id/docs
 * - `managed.ts`: POST /api/apps/managed, GET managed/:provisioningId/status, DELETE managed/:provisioningId
 * - `marketplace.ts`: GET /api/apps/marketplace
 * - `paletteEntries.ts`: GET /api/apps/palette-entries
 * - `shared.ts`: the reply for an app's refusal (AppError) and schema parts used by several files
 */

export { replyServiceError } from './app/shared.js';
export { MAX_LOG_TAIL, DEFAULT_LOG_TAIL, clampLogTail } from './app/container.js';

export function routeApps(fastify: FastifyInstance) {
    routeAppList(fastify);
    routeAppSettings(fastify);
    routeAppRegistration(fastify);
    routeAppInstall(fastify);
    routeAppEmbeddedToken(fastify);
    routeAppUpdate(fastify);
    routeAppIngress(fastify);
    routeAppSidecars(fastify);
    routeAppContainer(fastify);
    routeAppTasks(fastify);
    routeAppDocs(fastify);
    routeAppManaged(fastify);
    routeAppMarketplace(fastify);
    routeAppPaletteEntries(fastify);
    routeAppFeatures(fastify);
}
