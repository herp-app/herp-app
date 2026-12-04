import * as Configs from "./serverconfig/index.js";
import MigrationService from "./system/migrations/MigrationService.js";
import ConfigMigrationAdapter from "./system/migrations/ConfigMigrationAdapter.js";
import MongoMigrationAdapter from "./system/migrations/MongoMigrationAdapter.js";
import SystemConfigurationService from "./system/configurations/SystemConfigurationService.js";
import ConfigurationService from "./system/configurations/ConfigurationService.js";
import ConfigTypeRegistry from "./system/configTypes/ConfigTypeRegistry.js";
import BundleService from "./system/bundles/BundleService.js";
import FeatureService from "./system/features/FeatureService.js";
import EntityService from "./system/entities/EntityService.js";
import ContentService from "./system/content/ContentService.js";
import MongoAdapter from "./adapters/MongoAdapter.js";
import TranslationService from "./system/translations/TranslationService.js";
import ContentResolver from "./resolvers/ContentResolver.js";
import MenuService from "./system/menu/MenuService.js";
import FieldService from "./system/fields/FieldService.js";
import ListService from "./system/lists/ListService.js";
import FormService from "./system/forms/FormService.js";
import LayoutService from "./system/layout/LayoutService.js";
import ViewService from "./system/views/ViewService.js";
import AppService from "./system/apps/AppService.js";
import FieldWidgetService from "./system/fieldWidgets/FieldWidgetService.js";
import contentSystemConfiguration from "./system/content/ContentSystemConfigurations.js";
import layoutSystemConfiguration from "./system/layout/LayoutSystemConfigurations.js";
import userSystemConfiguration from "./system/user/UserSystemConfigurations.js";
import tenantSystemConfiguration from "./system/configurations/TenantSystemConfigurations.js";
import roleSystemConfiguration from "./system/user/RoleSystemConfigurations.js";
import userDevicesLoggedInSystemConfiguration from "./system/user/UserDevicesLoggedInSystemConfigurations.js";
import FieldWidgetTypeService from "./system/fieldWidgets/FieldWidgetTypeService.js";
import DisplayService from "./system/displays/DisplayService.js";
import DashboardService from "./system/dashboards/DashboardService.js";
import AssetTypeService from "./system/assetTypes/AssetTypeService.js";
import AssetTypeResolver from "./resolvers/AssetTypeResolver.js";
import AssetResolver from "./resolvers/AssetResolver.js";
import AssetService from "./system/assets/AssetService.js";
import BlobService from "./system/blobs/BlobService.js";
import assetSystemConfiguration from "./system/assets/AssetSystemConfigurations.js";
import vocabularySystemConfiguration from "./system/vocabularies/VocabularySystemConfigurations.js";
import assetTypeSystemConfiguration from "./system/assetTypes/AssetTypeSystemConfigurations.js";
import systemDashboardConfiguration from "./system/coreUpdate/systemDashboardConfiguration.js";
import adminDashboardConfiguration from "./system/adminDashboard/adminDashboardConfiguration.js";
import setupDashboardConfiguration from "./system/configurations/setupDashboardConfiguration.js";
import homeDashboardConfiguration from "./system/configurations/homeDashboardConfiguration.js";
import filterSystemConfiguration from "./system/filters/FilterSystemConfigurations.js";
import PersonaService from "./system/personas/PersonaService.js";
import personaSystemConfiguration from "./system/personas/PersonaSystemConfigurations.js";
import userApiKeysSystemConfiguration from "./system/user/UserApiKeysSystemConfigurations.js";
import versionSystemConfiguration from "./system/versions/VersionSystemConfigurations.js";
import commentSystemConfiguration from "./system/comments/CommentSystemConfigurations.js";
import notificationSystemConfiguration from "./system/notifications/NotificationSystemConfigurations.js";
import workflowTaskSystemConfiguration from "./system/workflows/tasks/WorkflowTaskSystemConfigurations.js";
import VersionService from "./system/versions/VersionService.js";
import VersionSnapshotService from "./system/versions/VersionSnapshotService.js";
import VersionResolver from "./resolvers/VersionResolver.js";
import CommentResolver from "./resolvers/CommentResolver.js";
import NotificationResolver from "./resolvers/NotificationResolver.js";
import NotificationService from "./system/notifications/NotificationService.js";
import CronService from "./system/cron/CronService.js";
import CounterService from "./system/counters/CounterService.js";
import SecretService from "./system/secrets/SecretService.js";
import { importLegacyIndexes, reportLegacyResets } from "./system/counters/legacyIndexImport.js";
import TimelineConfigService from "./system/timelines/TimelineConfigService.js";
import TimelineResolver from "./resolvers/TimelineResolver.js";
import WorkflowConfigService from "./system/workflows/WorkflowConfigService.js";
import WorkflowResolver from "./resolvers/WorkflowResolver.js";
import WorkflowTaskResolver from "./resolvers/WorkflowTaskResolver.js";
import NodeTypeService from "./system/workflows/engine/NodeTypeService.js";
import { registerWorkflowTaskCollaborationHost } from "./system/workflows/tasks/WorkflowTaskCollaborationHost.js";
import JobStore from "./system/workflows/engine/JobStore.js";
import TriggerStateStore from "./system/workflows/engine/TriggerStateStore.js";
import WorkflowTriggerService from "./system/workflows/engine/WorkflowTriggerService.js";
import WorkflowRetentionService from "./system/workflows/engine/WorkflowRetentionService.js";
import WorkflowTaskService from "./system/workflows/tasks/WorkflowTaskService.js";
import SystemLogMessageService from "./system/systemLogMessages/SystemLogMessageService.js";
import CoreIdentityService from "./system/coreUpdate/CoreIdentityService.js";
import CoreUpdateService from "./system/coreUpdate/CoreUpdateService.js";
import CoreUpdateResolver from "./resolvers/CoreUpdateResolver.js";
import SearchIndexResolver from "./resolvers/SearchIndexResolver.js";
import AppResolver from "./resolvers/AppResolver.js";
import BlockDocumentTypeResolver from "./resolvers/BlockDocumentTypeResolver.js";
import BundleResolver from "./resolvers/BundleResolver.js";
import ConfigurationResolver from "./resolvers/ConfigurationResolver.js";
import ContextResolver from "./resolvers/ContextResolver.js";
import DashboardResolver from "./resolvers/DashboardResolver.js";
import DisplayResolver from "./resolvers/DisplayResolver.js";
import EntityResolver from "./resolvers/EntityResolver.js";
import FieldResolver from "./resolvers/FieldResolver.js";
import FieldWidgetResolver from "./resolvers/FieldWidgetResolver.js";
import FormResolver from "./resolvers/FormResolver.js";
import FormCollaborationResolver from "./resolvers/FormCollaborationResolver.js";
import LayoutResolver from "./resolvers/LayoutResolver.js";
import MenuResolver from "./resolvers/MenuResolver.js";
import PersonaResolver from "./resolvers/PersonaResolver.js";
import ViewResolver from "./resolvers/ViewResolver.js";
import VocabularyResolver from "./resolvers/VocabularyResolver.js";
import SystemLogMessageResolver from "./resolvers/SystemLogMessageResolver.js";
import CloudResolver from "./resolvers/CloudResolver.js";
import { applyCoreMigrations } from "./system/coreUpdate/coreMigrations.js";
import { isUpdateCandidateBoot } from "./system/coreUpdate/coreBoot.js";
import Schema from "./system/schemas/Schema.js";
import ContextService from "./system/contexts/ContextService.js";
import { initSearchEngine } from "./system/search/SearchEngineFactory.js";
import IndexerService from "./system/search/IndexerService.js";
import SecurityReconciliation from "./system/security/SecurityReconciliation.js";
import { assertCoreCredentialsSensitive } from "./system/utils/sensitiveValues.js";
import { consoleError } from "./system/utils/helper.js";

/**
 * @file The boot sequence of the system layer, in dependency order — shared by the HTTP server and
 * every other entry point (herp-cli maintenance commands, reindex).
 */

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
    // The schema classes of the registered config types, before the first service of a lifecycle
    // slot boots (LIFECYCLE_SLOTS): SchemaService answers a registered type only after this.
    await ConfigTypeRegistry.getInstance().loadRuntime();
    // Counters before the boot migrations can draw from them: the values of a former
    // indexes.yml move into the database first. A candidate boot leaves the file alone — it
    // shares the configuration folder with the core it may be rolled back to.
    await CounterService.getInstance().init();
    // The index of the secret rows; the keyring itself is made only by the first secret written.
    await SecretService.getInstance().init();
    const legacyResets = isUpdateCandidateBoot() ? [] : await importLegacyIndexes();

    // Load all SystemConfigurations
    contentSystemConfiguration();
    layoutSystemConfiguration();
    userSystemConfiguration();
    tenantSystemConfiguration();
    roleSystemConfiguration();
    userDevicesLoggedInSystemConfiguration();
    userApiKeysSystemConfiguration();
    filterSystemConfiguration();
    personaSystemConfiguration();
    versionSystemConfiguration();
    commentSystemConfiguration();
    notificationSystemConfiguration();
    workflowTaskSystemConfiguration();
    assetSystemConfiguration();
    vocabularySystemConfiguration();
    assetTypeSystemConfiguration();
    // The System Manager: dashboard + layout + admin menu, all system configuration.
    systemDashboardConfiguration();
    // The Admin Overview: the admin landing dashboard (replaces the old "Welcome" page).
    adminDashboardConfiguration();
    homeDashboardConfiguration();
    setupDashboardConfiguration();

    SystemConfigurationService.getInstance().init();
    MigrationService.getInstance().registerAdapter(new ConfigMigrationAdapter());
    MigrationService.getInstance().registerAdapter(new MongoMigrationAdapter());
    await MigrationService.getInstance().init();
    // The core knowing itself (read-only), then its shipped history, then the stamp — in exactly
    // this order: the shipped migrations select their range FROM the previous stamp, so stamping
    // first would collapse the range on the one boot that has work to do. A candidate boot applies
    // the migrations but never stamps: the old core is still what runs, and the stamp is the new
    // core's first normal boot's to make.
    await CoreIdentityService.getInstance().init();
    await applyCoreMigrations();
    if (!isUpdateCandidateBoot()) {
        await CoreIdentityService.getInstance().stampVersion();
    }
    await ConfigurationService.getInstance().loadConfigurations();
    // A former reset cron needs a counter definition with a period now — logged until it has one.
    await reportLegacyResets(legacyResets);
    // Lists must precede the field registry: enumeration fields with
    // options.itemsSource resolve their items from ListService at construction.
    await ListService.getInstance().init();
    await FieldService.getInstance().init();
    await FieldWidgetTypeService.getInstance().init();
    await FieldWidgetService.getInstance().init();
    await BundleService.getInstance().init();
    await FeatureService.getInstance().init();
    await EntityService.getInstance().init();
    await MenuService.getInstance().init();
    await PersonaService.getInstance().init();
    await ContentService.getInstance().init();

    // ContentResolver registers all permissions
    await ContentResolver.getInstance();
    // The credential fields are never handed out because their schema flags them sensitive. A
    // configuration that drops the flag would expose them again, so the boot refuses it outright.
    assertCoreCredentialsSensitive();

    // Versions module — register the snapshot store on the versions DB, then
    // subscribe to content changes (light history requires the system__versions
    // collection from ContentService.init above).
    await VersionSnapshotService.getInstance().init();
    // First normal boot of a release (run() skips an update candidate itself): redact credential
    // history the old core may still have written during the update window; an installation
    // updated past 0.8.6 also gets the review.
    try {
        await SecurityReconciliation.getInstance().run();
    } catch (error) {
        consoleError("Security reconciliation failed", error);
        SystemLogMessageService.getInstance().log({
            message: `Security reconciliation failed: ${error instanceof Error ? error.message : String(error)}`,
            variant: "error",
            source: "server",
            category: "administration",
            details: error instanceof Error ? error.stack : undefined,
        });
    }
    VersionService.getInstance().init();
    // Register the version read/reconstruct permissions.
    VersionResolver.getInstance();
    // Register the comment permissions.
    CommentResolver.getInstance();
    // Register the notification permissions.
    NotificationResolver.getInstance();
    // Cron infrastructure: prepare the lock collection, then let apps
    // register their scheduled jobs (e.g. notification retention).
    await CronService.getInstance().init();
    NotificationService.getInstance().init();
    // Timeline host — load configs (read), register permissions.
    await TimelineConfigService.getInstance().init();
    TimelineResolver.getInstance();
    // Workflow configs — load (read), register permissions.
    await WorkflowConfigService.getInstance().init();
    WorkflowResolver.getInstance();
    // Registers the guard of its task events before the first task is opened.
    WorkflowTaskResolver.getInstance();
    // Workflow engine: node registry, job collection (indexes), trigger
    // subscription on the content-change bus. The RunnerHost itself is armed
    // in index.ts next to CronService — non-server entry points must not
    // execute jobs.
    NodeTypeService.getInstance().init();
    // Task fill-in forms collaborate through a HOSTED room (no registered
    // Form behind the id) — the workflow registers its host here, the
    // collaboration resolver stays feature-agnostic.
    registerWorkflowTaskCollaborationHost();
    await JobStore.getInstance().init();
    await TriggerStateStore.getInstance().init();
    WorkflowTriggerService.getInstance().init();
    // Daily retention sweep: finished jobs + orphaned trigger states.
    WorkflowRetentionService.getInstance().init();
    // The blob GC keeps the files parked at tasks of running jobs.
    WorkflowTaskService.getInstance().init();

    // Register system resolver context for expression resolution in Schema.build()
    Schema.setSystemResolverContext(() => ContextService.getInstance().getSystemResolverContext());

    await AppService.getInstance().init();
    // App-provided workflow node types: one node type per app
    // `node` endpoint. After the registry is loaded; installApp
    // re-runs this so new apps need no restart.
    NodeTypeService.getInstance().registerAppNodeTypes();
    // The core's own update discovery — armed only when the core manages its own container.
    // Register the System read/update permissions with it.
    CoreUpdateResolver.getInstance();
    await CoreUpdateService.getInstance().init();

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
    // Register the SearchIndex/manage permission behind the reindex/repair endpoints.
    SearchIndexResolver.getInstance();
    // The remaining resolvers register their permissions in the constructor too. Primed here so
    // the catalogue (GET /permissions) is complete from the start and not only after each
    // resolver's first request.
    AppResolver.getInstance();
    BlockDocumentTypeResolver.getInstance();
    BundleResolver.getInstance();
    ConfigurationResolver.getInstance();
    ContextResolver.getInstance();
    DashboardResolver.getInstance();
    DisplayResolver.getInstance();
    EntityResolver.getInstance();
    FieldResolver.getInstance();
    FieldWidgetResolver.getInstance();
    FormResolver.getInstance();
    FormCollaborationResolver.getInstance();
    LayoutResolver.getInstance();
    MenuResolver.getInstance();
    PersonaResolver.getInstance();
    ViewResolver.getInstance();
    VocabularyResolver.getInstance();
    SystemLogMessageResolver.getInstance();
    // System__cloud exists only while Cloud Connect does: switched off, its permissions are no
    // more offered than its routes.
    if (Configs.getCloudConfig().enabled) {
        CloudResolver.getInstance();
    }
};
