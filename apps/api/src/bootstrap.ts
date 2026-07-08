import * as Configs from "./serverconfig/index.js";
import MigrationService from "./system/migrations/MigrationService.js";
import ConfigMigrationAdapter from "./system/migrations/ConfigMigrationAdapter.js";
import MongoMigrationAdapter from "./system/migrations/MongoMigrationAdapter.js";
import SystemConfigurationService from "./system/configurations/SystemConfigurationService.js";
import ConfigurationService from "./system/configurations/ConfigurationService.js";
import BundleService from "./system/bundles/BundleService.js";
import EntityService from "./system/entities/EntityService.js";
import ContentService from "./system/content/ContentService.js";
import MongoAdapter from "./adapters/MongoAdapter.js";
import TranslationService from "./system/translations/TranslationService.js";
import ContentResolver from "./resolvers/ContentResolver.js";
import MenuService from "./system/menu/MenuService.js";
import FieldService from "./system/fields/FieldService.js";
import WorkflowService from "./system/workflows/WorkflowService.js";
import NodeTypeService from "./system/workflows/nodes/nodeTypes/NodeTypeService.js";
import JobService from "./system/workflowsExecution/job/JobService.js";
import FormService from "./system/forms/FormService.js";
import LayoutService from "./system/layout/LayoutService.js";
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
import AssetTypeService from "./system/assetTypes/AssetTypeService.js";
import AssetTypeResolver from "./resolvers/AssetTypeResolver.js";
import AssetResolver from "./resolvers/AssetResolver.js";
import AssetService from "./system/assets/AssetService.js";
import BlobService from "./system/blobs/BlobService.js";
import assetSystemConfiguration from "./system/assets/AssetSystemConfigurations.js";
import assetTypeSystemConfiguration from "./system/assetTypes/AssetTypeSystemConfigurations.js";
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
import IndexService from "./system/utils/indexProvider/IndexService.js";
import TimelineConfigService from "./system/timelines/TimelineConfigService.js";
import TimelineResolver from "./resolvers/TimelineResolver.js";
import SystemLogMessageService from "./system/systemLogMessages/SystemLogMessageService.js";
import Schema from "./system/schemas/Schema.js";
import ContextService from "./system/contexts/ContextService.js";
import { initSearchEngine } from "./system/search/SearchEngineFactory.js";
import IndexerService from "./system/search/IndexerService.js";

/**
 * Boots the herp system layer: database connection, system configurations,
 * migrations, and all Services/Resolvers — everything required before the
 * HTTP server (or any other entry point, e.g. herp-cli) can operate.
 *
 * Deliberately stops short of starting the HTTP server, websockets and cron
 * jobs so that non-server entry points (maintenance commands, reindex) can
 * reuse the exact same bootstrap without serving traffic or arming schedules.
 */
export const bootstrapSystem = async (): Promise<void> => {
    const serverConfigs = Configs.getServerConfigs();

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
    assetSystemConfiguration();
    assetTypeSystemConfiguration();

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
    // Reset scheduled index counters (e.g. weekly serial reset for inquiry/order numbers).
    IndexService.getInstance().init();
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
    await AssetTypeService.getInstance().init();
    // Register the assetType admin + asset permissions, blob store and the
    // nightly GC/manifest job.
    AssetTypeResolver.getInstance();
    AssetResolver.getInstance();
    BlobService.getInstance().init();
    AssetService.getInstance().init();
    await LayoutService.getInstance().init();
    await ViewService.getInstance().init();

    // Search engine: resolve (Meilisearch when configured, else in-memory) and
    // probe reachability. Non-fatal so the app still boots if search is down.
    await initSearchEngine();
    // Keep the index in sync with content changes.
    IndexerService.getInstance().init();
};
