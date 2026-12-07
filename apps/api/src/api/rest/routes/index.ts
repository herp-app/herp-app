import type { FastifyInstance } from "fastify";
import { routeBundles } from "./bundles.js";
import { routeContent } from "./content.js";
import { routeContentSearch } from "./contentSearch.js";
import { routeEntities } from "./entities.js";
import { routeInstall } from "./install.js";
import { routeUsers } from "./users.js";
import { routeTranslations } from "./translation.js";
import { routeMenus } from "./menus.js";
import { routeLayouts } from "./layouts.js";
import { routeFields } from "./fields.js";
import { routeApps } from "./app.js";
import { routeForms } from "./forms.js";
import { routeFormsCollaboration } from "./formsCollaboration.js";
import { routeViews } from "./views.js";
import { routeFieldWidgets } from "./fieldWidgets.js";
import { routeBlocks } from "./blocks.js";
import { routeDisplays } from "./displays.js";
import { routeDashboards } from "./dashboards.js";
import { routeContexts } from "./contexts.js";
import { routePersonas } from "./personas.js";
import { routeCollaboration } from "./collaboration.js";
import { routeHealth } from "./health.js";
import { routeSystemLogMessages } from "./systemLogMessages.js";
import { routeVersions } from "./versions.js";
import { routeComments } from "./comments.js";
import { routeTimelines } from "./timelines.js";
import { routeWorkflows } from "./workflows.js";
import { routeNotifications } from "./notifications.js";
import { routeAssetTypes } from "./assetTypes.js";
import { routeAssets } from "./assets.js";
import { routeVocabularies } from "./vocabularies.js";
import { routeUsages } from "./usages.js";
import { routeConfiguration } from "./configuration.js";
import { routeSystemUpdate } from "./systemUpdate.js";
import { routeSystemSearch } from "./systemSearch.js";
import { routeSystemCounters } from "./systemCounters.js";
import { routeSecrets } from "./secrets.js";
import { routePermissions } from "./permissions.js";
import { routeCloud } from "./cloud.js";
import { getCloudConfig } from "../../../serverconfig/index.js";

/**
 * @file Registers every REST route group of the api on the fastify instance.
 */

export function registerRoutes(fastify: FastifyInstance) {
    routeHealth(fastify);
    routeSystemUpdate(fastify);
    routeUsers(fastify);
    routePermissions(fastify);
    routeInstall(fastify);
    routeBundles(fastify);
    routeFields(fastify);
    routeFieldWidgets(fastify);
    routeBlocks(fastify);
    routeEntities(fastify);
    routeContent(fastify);
    routeContentSearch(fastify);
    routeTranslations(fastify);
    routePersonas(fastify);
    routeMenus(fastify);
    routeApps(fastify);
    routeLayouts(fastify);
    routeForms(fastify);
    routeDisplays(fastify);
    routeDashboards(fastify);
    routeAssetTypes(fastify);
    routeAssets(fastify);
    routeVocabularies(fastify);
    routeUsages(fastify);
    routeViews(fastify);
    routeFormsCollaboration(fastify);
    routeContexts(fastify);
    routeCollaboration(fastify);
    routeSystemLogMessages(fastify);
    routeVersions(fastify);
    routeComments(fastify);
    routeTimelines(fastify);
    routeWorkflows(fastify);
    routeNotifications(fastify);
    routeConfiguration(fastify);
    routeSystemSearch(fastify);
    routeSystemCounters(fastify);
    routeSecrets(fastify);
    // Read when the routes are registered, not when this module loads: switched off, Cloud Connect
    // has no route at all.
    if (getCloudConfig().enabled) {
        routeCloud(fastify);
    }
}