import * as Configs from "./serverconfig";
import { consoleLog, consoleError } from "./system/utils/helper";
import SystemConfigurationService from "./system/configurations/SystemConfigurationService";
import ConfigurationService from "./system/configurations/ConfigurationService";
import BundleService from "./system/bundles/BundleService";
import EntityService from "./system/entities/EntityService";
import ContentService from "./system/content/ContentService";
import MongoAdapter from "./adapters/MongoAdapter";
import RestService from "./api/rest/RestService";
import TranslationService from "./system/translations/TranslationService";
import ContentResolver from "./resolvers/ContentResolver";
import MenuService from "./system/menu/MenuService";
import FieldService from "./system/fields/FieldService";
import WorkflowService from "./system/workflows/WorkflowService";
import NodeTypeService from "./system/workflows/nodes/nodeTypes/NodeTypeService";
import JobService from "./system/workflowsExecution/job/JobService";
import FormService from "./system/forms/FormService";
import LayoutService from "./system/layout/LayoutService";
import SocketService from "./api/websocket/SocketService";
import ViewService from "./system/views/ViewService";
import MicroserviceService from "./system/microservices/MicroserviceService";
import FieldWidgetService from "./system/fieldWidgets/FieldWidgetService";
import contentSystemConfiguration from "./system/content/ContentSystemConfigurations";
import layoutSystemConfiguration from "./system/layout/LayoutSystemConfigurations";
import userSystemConfiguration from "./system/user/UserSystemConfigurations";
import roleSystemConfiguration from "./system/user/RoleSystemConfigurations";
import userDevicesLoggedInSystemConfiguration from "./system/user/UserDevicesLoggedInSystemConfigurations";
import { nodeTypeMetaSystemConfiguration } from "./system/workflows/nodes/nodeTypes/NodeTypeSystemConfigurations";
import FieldWidgetTypeService from "./system/fieldWidgets/FieldWidgetTypeService";
import DisplayService from "./system/displays/DisplayService";
import filterSystemConfiguration from "./system/filters/FilterSystemConfigurations";
import PersonaService from "./system/personas/PersonaService";
import personaSystemConfiguration from "./system/personas/PersonaSystemConfigurations";
import userApiKeysSystemConfiguration from "./system/user/UserApiKeysSystemConfigurations";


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
    await MongoAdapter.getInstance().init();

    // Load all SystemConfigurations
    contentSystemConfiguration();
    layoutSystemConfiguration();
    userSystemConfiguration();
    roleSystemConfiguration();
    userDevicesLoggedInSystemConfiguration();
    userApiKeysSystemConfiguration();
    nodeTypeMetaSystemConfiguration();
    filterSystemConfiguration();
    personaSystemConfiguration();

    SystemConfigurationService.getInstance().init();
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
    
    // workflow init
    NodeTypeService.getInstance().init();
    await WorkflowService.getInstance().init();
    await JobService.getInstance().init();
    await MicroserviceService.getInstance().init();
    
    await TranslationService.getInstance().init();
    await FormService.getInstance().init();
    await DisplayService.getInstance().init();
    await LayoutService.getInstance().init();
    await ViewService.getInstance().init();
    
    await RestService.getInstance().start();
    const server = RestService.getInstance().getServer();
    SocketService.getInstance().init(server);

    const bundles = BundleService.getInstance().getBundles();
    const entities = EntityService.getInstance().getEntities();
    const workflows = WorkflowService.getInstance().getWorkflows();
    const forms = FormService.getInstance().getForms();
    const displays = DisplayService.getInstance().getDisplays();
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
start({ config: serverConfigs, db: dbConfigs });
