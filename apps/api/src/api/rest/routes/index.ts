import { FastifyInstance } from "fastify";
import { routeBundles } from "./bundles";
import { routeContent } from "./content";
import { routeEntities } from "./entities";
import { routeInstall } from "./install";
import { routeUsers } from "./users";
import { routeTranslations } from "./translation";
import { routeMenus } from "./menus";
import { routeLayouts } from "./layouts";
import { routeFields } from "./fields";
import { routeNodes } from "./nodes";
import { routeMicroservices } from "./microservice";
import { routeRunner } from "./runner";
import { routeForms } from "./forms";
import { routeFormsCollaboration } from "./formsCollaboration";
import { routeViews } from "./views";
import { routeWorkflows } from "./workflows";
import { routeFieldWidgets } from "./fieldWidgets";
import { routeDisplays } from "./displays";
import { routeContexts } from "./contexts";
import { routePersonas } from "./personas";

export function registerRoutes(fastify: FastifyInstance) {

    routeUsers(fastify);
    routeInstall(fastify);
    routeBundles(fastify);
    routeFields(fastify);
    routeFieldWidgets(fastify);
    routeEntities(fastify);
    routeContent(fastify);
    routeTranslations(fastify);
    routePersonas(fastify);
    routeMenus(fastify);
    routeNodes(fastify);
    routeMicroservices(fastify);
    routeRunner(fastify);
    routeLayouts(fastify);
    routeForms(fastify);
    routeDisplays(fastify);
    routeViews(fastify);
    routeFormsCollaboration(fastify);
    routeWorkflows(fastify);
    routeContexts(fastify);
}