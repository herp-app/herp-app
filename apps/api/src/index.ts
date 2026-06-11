import * as Configs from "./serverconfig/index.js";
import { consoleLog, consoleError } from "./system/utils/helper.js";
import MigrationService from "./system/migrations/MigrationService.js";
import ConfigMigrationAdapter from "./system/migrations/ConfigMigrationAdapter.js";
import MongoMigrationAdapter from "./system/migrations/MongoMigrationAdapter.js";
import SystemConfigurationService from "./system/configurations/SystemConfigurationService.js";
import ConfigurationService from "./system/configurations/ConfigurationService.js";
import BundleService from "./system/bundles/BundleService.js";
import EntityService from "./system/entities/EntityService.js";
import ContentService from "./system/content/ContentService.js";
import MongoAdapter from "./adapters/MongoAdapter.js";
import RestService from "./api/rest/RestService.js";
import TranslationService from "./system/translations/TranslationService.js";
import ContentResolver from "./resolvers/ContentResolver.js";
import MenuService from "./system/menu/MenuService.js";
import FieldService from "./system/fields/FieldService.js";
import WorkflowService from "./system/workflows/WorkflowService.js";
import NodeTypeService from "./system/workflows/nodes/nodeTypes/NodeTypeService.js";
import JobService from "./system/workflowsExecution/job/JobService.js";
import FormService from "./system/forms/FormService.js";
import LayoutService from "./system/layout/LayoutService.js";
import SocketService from "./api/websocket/SocketService.js";
import ViewService from "./system/views/ViewService.js";
import MicroserviceService from "./system/microservices/MicroserviceService.js";
import FieldWidgetService from "./system/fieldWidgets/FieldWidgetService.js";
import contentSystemConfiguration from "./system/content/ContentSystemConfigurations.js";
import layoutSystemConfiguration from "./system/layout/LayoutSystemConfigurations.js";
import userSystemConfiguration from "./system/user/UserSystemConfigurations.js";
import tenantSystemConfiguration from "./system/configurations/TenantSystemConfigurations.js";
import roleSystemConfiguration from "./system/user/RoleSystemConfigurations.js";
import userDevicesLoggedInSystemConfiguration from "./system/user/UserDevicesLoggedInSystemConfigurations.js";
import { nodeTypeMetaSystemConfiguration } from "./system/workflows/nodes/nodeTypes/NodeTypeSystemConfigurations.js";
import FieldWidgetTypeService from "./system/fieldWidgets/FieldWidgetTypeService.js";
import DisplayService from "./system/displays/DisplayService.js";
import DashboardService from "./system/dashboards/DashboardService.js";
import filterSystemConfiguration from "./system/filters/FilterSystemConfigurations.js";
import PersonaService from "./system/personas/PersonaService.js";
import personaSystemConfiguration from "./system/personas/PersonaSystemConfigurations.js";
import userApiKeysSystemConfiguration from "./system/user/UserApiKeysSystemConfigurations.js";
import versionSystemConfiguration from "./system/versions/VersionSystemConfigurations.js";
import commentSystemConfiguration from "./system/comments/CommentSystemConfigurations.js";
import notificationSystemConfiguration from "./system/notifications/NotificationSystemConfigurations.js";
import VersionService from "./system/versions/VersionService.js";
import VersionSnapshotService from "./system/versions/VersionSnapshotService.js";
import VersionResolver from "./resolvers/VersionResolver.js";
import CommentResolver from "./resolvers/CommentResolver.js";
import NotificationResolver from "./resolvers/NotificationResolver.js";
import NotificationService from "./system/notifications/NotificationService.js";
import CronService from "./system/cron/CronService.js";
import TimelineConfigService from "./system/timelines/TimelineConfigService.js";
import TimelineResolver from "./resolvers/TimelineResolver.js";
import SystemLogMessageService from "./system/systemLogMessages/SystemLogMessageService.js";
import Schema from "./system/schemas/Schema.js";
import ContextService from "./system/contexts/ContextService.js";


// Load server configurations
const dbConfigs = Configs.getDatabaseConfig();
const serverConfigs = Configs.getServerConfigs();

consoleLog(`Running environment ${process.env.NODE_ENV || "dev"}`);

// Catch unhandling unexpected exceptions
process.on("uncaughtException", (error: Error) => {
  console.error(`uncaughtException ${error.message}`, error);
});

// Catch unhandling rejected promises
process.on("unhandledRejection", (reason: any) => {
  consoleError(`unhandledRejection ${reason}`, reason);
});


const start = async ({config, db}) => {
    // Init SystemLogMessageService early so all errors get logged
    SystemLogMessageService.getInstance().init(serverConfigs.logDir ?? "logs");

    await MongoAdapter.getInstance().init();

    // Load all SystemConfigurations
    contentSystemConfiguration();
    layoutSystemConfiguration();
    userSystemConfiguration();
    tenantSystemConfiguration();
    roleSystemConfiguration();
    userDevicesLoggedInSystemConfiguration();
    userApiKeysSystemConfiguration();
    nodeTypeMetaSystemConfiguration();
    filterSystemConfiguration();
    personaSystemConfiguration();
    versionSystemConfiguration();
    commentSystemConfiguration();
    notificationSystemConfiguration();

    SystemConfigurationService.getInstance().init();
    MigrationService.getInstance().registerAdapter(new ConfigMigrationAdapter());
    MigrationService.getInstance().registerAdapter(new MongoMigrationAdapter());
    await MigrationService.getInstance().init();
    await ConfigurationService.getInstance().loadConfigurations();
    await FieldService.getInstance().init();
    await FieldWidgetTypeService.getInstance().init();
    await FieldWidgetService.getInstance().init();
    await BundleService.getInstance().init();
    await EntityService.getInstance().init();
    await MenuService.getInstance().init();
    await PersonaService.getInstance().init();
    await ContentService.getInstance().init();
    
    // ContentResolver registers all permissions
    await ContentResolver.getInstance();

    // Versions module — register the snapshot store on the versions DB, then
    // subscribe to content changes (light history requires the system__versions
    // collection from ContentService.init above).
    await VersionSnapshotService.getInstance().init();
    VersionService.getInstance().init();
    // Register the version read/reconstruct permissions.
    VersionResolver.getInstance();
    // Register the comment permissions.
    CommentResolver.getInstance();
    // Register the notification permissions.
    NotificationResolver.getInstance();
    // Cron infrastructure: prepare the lock collection, then let services
    // register their scheduled jobs (e.g. notification retention).
    await CronService.getInstance().init();
    NotificationService.getInstance().init();
    // Timeline host — load configs (read), register permissions.
    await TimelineConfigService.getInstance().init();
    TimelineResolver.getInstance();

    // Register system resolver context for expression resolution in Schema.build()
    Schema.setSystemResolverContext(() => ContextService.getInstance().getSystemResolverContext());
    
    // workflow init
    NodeTypeService.getInstance().init();
    await WorkflowService.getInstance().init();
    await JobService.getInstance().init();
    await MicroserviceService.getInstance().init();
    
    await TranslationService.getInstance().init();
    await FormService.getInstance().init();
    await DisplayService.getInstance().init();
    await DashboardService.getInstance().init();
    await LayoutService.getInstance().init();
    await ViewService.getInstance().init();
    
    await RestService.getInstance().start();
    const server = RestService.getInstance().getServer();
    SocketService.getInstance().init(server);

    // Arm scheduled jobs now that all services have registered.
    CronService.getInstance().start();
    const stopCron = () => CronService.getInstance().stop();
    process.on("SIGTERM", stopCron);
    process.on("SIGINT", stopCron);

    const bundles = BundleService.getInstance().getBundles();
    const entities = EntityService.getInstance().getEntities();
    const workflows = WorkflowService.getInstance().getWorkflows();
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



// Start the server
start({ config: serverConfigs, db: dbConfigs }).catch((e) => {
    // eslint-disable-next-line no-console
    console.error("FATAL during start:", e?.message, "\n", e?.stack ?? e);
    process.exit(1);
});
