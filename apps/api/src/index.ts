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
import MicroserviceService from "./system/microservices/MicroserviceService.js";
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

consoleLog(`Running environment ${process.env.NODE_ENV || "dev"}`);

// Catch unhandling unexpected exceptions
process.on("uncaughtException", (error: Error) => {
  console.error(`uncaughtException ${error.message}`, error);
});

// Catch unhandling rejected promises
process.on("unhandledRejection", (reason: any) => {
  consoleError(`unhandledRejection ${reason}`, reason);
});


const start = async () => {
    // Boot the system layer (DB, configs, migrations, services).
    await bootstrapSystem();

    await RestService.getInstance().start();
    const server = RestService.getInstance().getServer();
    SocketService.getInstance().init(server);

    // Arm scheduled jobs now that all services have registered.
    CronService.getInstance().start();
    // Arm the embedded workflow runner (claim loop on workflow__jobs).
    RunnerHost.getInstance().start();
    // Converge managed services to what their deployed records prescribe (the application-builder
    // flow: deploy the configuration, restart, everything assembles). After the server listens on
    // purpose — a docker or registry failure is a log line and the hourly sweep's retry, never a
    // dead boot.
    MicroserviceService.getInstance().reconcileInBackground();
    // Registering a signal handler DISABLES Node's default exit-on-signal —
    // without an explicit exit the process keeps serving forever and the dev
    // watcher (tsx) can never restart it (it lingers as an unkillable
    // zombie holding the port). Stop the schedulers, then really leave.
    const shutdown = () => {
        CronService.getInstance().stop();
        RunnerHost.getInstance().stop();
        process.exit(0);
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
    const microservices = MicroserviceService.getInstance().getMicroservices();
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
Microservices(${microservices.length})`);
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
