import { consoleLog, consoleError } from "./system/utils/helper.js";
import { bootstrapSystem } from "./bootstrap.js";
import BundleService from "./system/bundles/BundleService.js";
import EntityService from "./system/entities/EntityService.js";
import RestService from "./api/rest/RestService.js";
import MenuService from "./system/menu/MenuService.js";
import FieldService from "./system/fields/FieldService.js";
import FormService from "./system/forms/FormService.js";
import LayoutService from "./system/layout/LayoutService.js";
import SocketService from "./api/websocket/SocketService.js";
import ViewService from "./system/views/ViewService.js";
import AppService from "./system/apps/AppService.js";
import FieldWidgetService from "./system/fieldWidgets/FieldWidgetService.js";
import FieldWidgetTypeService from "./system/fieldWidgets/FieldWidgetTypeService.js";
import DisplayService from "./system/displays/DisplayService.js";
import DashboardService from "./system/dashboards/DashboardService.js";
import PersonaService from "./system/personas/PersonaService.js";
import CronService from "./system/cron/CronService.js";
import WorkflowConfigService from "./system/workflows/WorkflowConfigService.js";
import RunnerHost from "./system/workflows/engine/RunnerHost.js";
import { isUpdateCandidateBoot } from "./system/coreUpdate/coreBoot.js";
import { runUpdateCandidate } from "./system/coreUpdate/updateCandidate.js";
import CloudConnectService from "./system/cloud/CloudConnectService.js";
import CloudAuditLog from "./system/cloud/CloudAuditLog.js";
import { reportCloudConfigWarnings } from "./system/cloud/cloudSettings.js";
import SecretService from "./system/secrets/SecretService.js";
import { reconcileApiKeySecrets } from "./system/secrets/apiKeySecrets.js";
import { getCloudConfig } from "./serverconfig/index.js";

/**
 * @file The entry point of the serving core: boots the system layer, starts REST, websockets,
 * schedulers, the workflow runner and Cloud Connect, and reports config and secret store problems once.
 */

consoleLog(`Running environment ${process.env.NODE_ENV || "dev"}`);

/** How long a shutdown waits for Cloud Connect to close its tunnel. */
const CLOUD_SHUTDOWN_GRACE_MS = 1000;

// Catch unhandling unexpected exceptions
process.on("uncaughtException", (error: Error) => {
  console.error(`uncaughtException ${error.message}`, error);
});

// Catch unhandling rejected promises
process.on("unhandledRejection", (reason: any) => {
  consoleError(`unhandledRejection ${reason}`, reason);
});


const start = async () => {
    // Boot the system layer (DB, configs, migrations, apps).
    await bootstrapSystem();

    await RestService.getInstance().start();
    const server = RestService.getInstance().getServer();
    SocketService.getInstance().init(server);

    // Arm scheduled jobs now that all services have registered.
    CronService.getInstance().start();
    // Arm the embedded workflow runner (claim loop on workflow__jobs).
    RunnerHost.getInstance().start();
    // Converge managed apps to what their deployed records prescribe (the application-builder
    // flow: deploy the configuration, restart, everything assembles). After the server listens on
    // purpose — a docker or registry failure is a log line and the hourly sweep's retry, never a
    // dead boot.
    AppService.getInstance().reconcileInBackground();
    // Cloud Connect, only in the serving process: never from bootstrapSystem, which herp-cli and
    // the update candidate share. Switched off it does not exist. A paired core takes up its
    // pairing in the background and opens its tunnel, whose envelopes go into the REST stack that
    // listens now; whatever fails there is the cloud status's to show, never a dead boot.
    reportCloudConfigWarnings();
    // Api key secrets still in their records move into the secret store first (it may make the
    // keyring), then the store's state is reported.
    reconcileApiKeySecrets()
        .then(() => SecretService.getInstance().reportAtBoot())
        .catch((error: Error) => consoleError(`The secret store could not be checked: ${error?.message}`, error));
    const cloud = getCloudConfig().enabled ? CloudConnectService.getInstance() : undefined;
    if (cloud) {
        CloudAuditLog.getInstance().init();
    }
    cloud?.start(RestService.getInstance().server).catch((error: Error) => consoleError(`Cloud Connect could not take up its pairing: ${error?.message}`, error));
    // Registering a signal handler DISABLES Node's default exit-on-signal —
    // without an explicit exit the process keeps serving forever and the dev
    // watcher (tsx) can never restart it (it lingers as an unkillable
    // zombie holding the port). Stop the schedulers, then really leave.
    // Cloud Connect closes its tunnel first, so the relay sees the core leave instead of waiting
    // for the silence; it gets at most a second for that.
    const shutdown = () => {
        CronService.getInstance().stop();
        RunnerHost.getInstance().stop();
        const cloudClosed = cloud?.stop().catch(() => undefined) ?? Promise.resolve();
        const atTheLatest = new Promise<void>((resolve) => setTimeout(resolve, CLOUD_SHUTDOWN_GRACE_MS));
        void Promise.race([cloudClosed, atTheLatest]).then(() => process.exit(0));
    };
    process.on("SIGTERM", shutdown);
    process.on("SIGINT", shutdown);

    const bundles = BundleService.getInstance().getBundles();
    const entities = EntityService.getInstance().getEntities();
    const forms = FormService.getInstance().getForms();
    const displays = DisplayService.getInstance().getDisplays();
    const dashboards = DashboardService.getInstance().getDashboards();
    const layouts = LayoutService.getInstance().getLayouts();
    const layoutEmbedded = LayoutService.getInstance().getLayoutEmbedded();
    const fields = FieldService.getInstance().getFields();
    const fieldWidgetTypes = FieldWidgetTypeService.getInstance().getFieldWidgetTypes();
    const fieldWidgets = FieldWidgetService.getInstance().getFieldWidgets();
    const menus = MenuService.getInstance().getMenus();
    const personas = PersonaService.getInstance().getPersonas();
    const views = ViewService.getInstance().getViews();
    const apps = AppService.getInstance().getApps();
    const workflows = WorkflowConfigService.getInstance().getWorkflows();



    consoleLog(`
Loaded configurations:
Fields(${fields.length}),
FieldWidgetTypes(${fieldWidgetTypes.length}),
FieldWidgets(${fieldWidgets.length}),
Bundles(${bundles.length}),
Entities(${entities.length}),
Displays(${displays.length}),
Dashboards(${dashboards.length}),
Forms(${forms.length}),
Layouts(${layouts.length}),
LayoutEmbedded(${layoutEmbedded.length}),
Views(${views.length}),
Menus(${menus.length}),
Personas(${personas.length}),
Workflows(${workflows.length}),
Apps(${apps.length})`);
};



// An update candidate never serves: it boots the system layer (migrations included), reports to
// the old core, and exits — the whole run is runUpdateCandidate's, exit codes included.
if (isUpdateCandidateBoot()) {
    void runUpdateCandidate();
} else {
    // Start the server
    start().catch((e) => {
        // eslint-disable-next-line no-console
        console.error("FATAL during start:", e?.message, "\n", e?.stack ?? e);
        process.exit(1);
    });
}
