import ConfigurationService from './ConfigurationService.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { consoleError, consoleLog } from '../utils/helper.js';

/**
 * @file Re-read the configuration files and rebuild every registry built from them, in bootstrap
 * order (LIFECYCLE_SLOTS, D8) — what an app installation and a hand edit of the yml tree call. A
 * registered config type rebuilds through its descriptor's runtime, every other registry as before.
 */

/**
 * Bring the running process back in line with the configuration files.
 *
 * The core reads the yml tree exactly once, at boot: `ConfigurationService.loadConfigurations()`
 * fills the file snapshot and every config service builds its registry from it. Everything the UI
 * asks for afterwards is answered from those registries — no endpoint ever touches the disk again,
 * and there is no filesystem watcher.
 *
 * That holds together as long as whoever writes a config also updates the matching registry, which
 * is what the designers do: they push into their own array right next to the migration they write.
 * Two paths do not, and cannot: an app installation, which only produces ensure operations, and
 * an operator editing a yml by hand. This is what those call.
 *
 * Order is the bootstrap order and is not cosmetic — fields before entities before content, bundles
 * before anything that might write a config back (`ConfigurationDAO.set` resolves a bundle name
 * through BundleService and files the config under "unknown" when it cannot). Both orders are the
 * one table of `configTypes/lifecycle.ts`, which `ConfigTypeRegistry.reloadPlan` follows.
 *
 * `SystemConfigurationService.init()` is deliberately not repeated: it appends the code-seeded
 * configurations into its own list without clearing, so a second call would double every one of
 * them. The apps read that list, they do not own it, and it cannot change without a restart
 * anyway. `AppService` is left out for the opposite reason — it keeps its registry correct
 * itself at every write, and it holds runtime state (candidates, provisionings) that no reload from
 * disk could reproduce.
 */
class ConfigurationReloadService {
    private static instance: ConfigurationReloadService;

    /** The reload currently running, if any. */
    private _running?: Promise<void>;

    public static getInstance(): ConfigurationReloadService {
        if (!ConfigurationReloadService.instance) {
            ConfigurationReloadService.instance = new ConfigurationReloadService();
        }
        return ConfigurationReloadService.instance;
    }

    private constructor() {}

    /**
     * Re-read the configuration files and rebuild every registry from them.
     *
     * Concurrent calls share one run: an installation applying several batches would otherwise walk
     * the whole tree once per batch, and two rebuilds interleaving over the same arrays is not
     * something the registries are written to survive.
     */
    public async reload(): Promise<void> {
        if (this._running) {
            return this._running;
        }

        this._running = this._reload().finally(() => {
            this._running = undefined;
        });

        return this._running;
    }

    private async _reload(): Promise<void> {
        const started = Date.now();

        // The snapshot first: every registry builds from it, so rebuilding them against the old one
        // would be a lot of work to arrive back where we started.
        await ConfigurationService.getInstance().loadConfigurations();

        // Imported here rather than at module level: several of these reach back into the
        // configuration layer, and a cycle at module-evaluation time is a boot failure.
        const [
            { default: FieldService },
            { default: FieldWidgetTypeService },
            { default: FieldWidgetService },
            { default: BundleService },
            { default: EntityService },
            { default: MenuService },
            { default: PersonaService },
            { default: ContentService },
            { default: TranslationService },
            { default: FormService },
            { default: DisplayService },
            { default: DashboardService },
            { default: AssetTypeService },
            { default: LayoutService },
            { default: ViewService },
            { default: TimelineConfigService },
            { default: WorkflowConfigService },
        ] = await Promise.all([
            import('../fields/FieldService.js'),
            import('../fieldWidgets/FieldWidgetTypeService.js'),
            import('../fieldWidgets/FieldWidgetService.js'),
            import('../bundles/BundleService.js'),
            import('../entities/EntityService.js'),
            import('../menu/MenuService.js'),
            import('../personas/PersonaService.js'),
            import('../content/ContentService.js'),
            import('../translations/TranslationService.js'),
            import('../forms/FormService.js'),
            import('../displays/DisplayService.js'),
            import('../dashboards/DashboardService.js'),
            import('../assetTypes/AssetTypeService.js'),
            import('../layout/LayoutService.js'),
            import('../views/ViewService.js'),
            import('../timelines/TimelineConfigService.js'),
            import('../workflows/WorkflowConfigService.js'),
        ]);

        // Sequential, in the bootstrap order — see the class comment. The order a reload runs them in
        // is LIFECYCLE_SLOTS' (reloadPlan below), which picks each by its name; a registered config
        // type's slot is rebuilt through its runtime.
        const registries: Array<{ name: string; reload: () => Promise<void> }> = [
            { name: 'fields', reload: () => FieldService.getInstance().reload() },
            { name: 'widget types', reload: () => FieldWidgetTypeService.getInstance().reload() },
            { name: 'field widgets', reload: () => FieldWidgetService.getInstance().reload() },
            { name: 'bundles', reload: () => BundleService.getInstance().reload() },
            { name: 'entities', reload: () => EntityService.getInstance().reload() },
            { name: 'menus', reload: () => MenuService.getInstance().reload() },
            { name: 'personas', reload: () => PersonaService.getInstance().reload() },
            { name: 'content schemas', reload: () => ContentService.getInstance().reload() },
            { name: 'timelines', reload: () => TimelineConfigService.getInstance().reload() },
            { name: 'workflows', reload: () => WorkflowConfigService.getInstance().reload() },
            { name: 'translations', reload: () => TranslationService.getInstance().reload() },
            { name: 'forms', reload: () => FormService.getInstance().reload() },
            { name: 'displays', reload: () => DisplayService.getInstance().reload() },
            { name: 'dashboards', reload: () => DashboardService.getInstance().reload() },
            { name: 'asset types', reload: () => AssetTypeService.getInstance().reload() },
            { name: 'layouts', reload: () => LayoutService.getInstance().reload() },
            { name: 'views', reload: () => ViewService.getInstance().reload() },
        ];

        // The Resolver cache has no expiry and still holds the instances of the registries being
        // replaced. Dropped before each registry, because a registry rebuilds from the ones before it
        // through the Resolver (the content schemas resolve their entity's fields).
        const { default: Resolver } = await import('../resolver/Resolver.js');

        const failed: Array<string> = [];
        const plan = ConfigTypeRegistry.getInstance().reloadPlan(registries);
        for (const registry of plan) {
            Resolver.clearCache();
            try {
                await registry.reload();
            } catch (e) {
                // Each registry restores its previous contents on failure, so the cost of one
                // failing is that it stays outdated — which is no reason for the other sixteen to.
                failed.push(registry.name);
                consoleError(`Reloading the ${registry.name} failed, they stay as they were`, e);
            }
        }

        // And once more after the last one: whatever was resolved during the loop may predate a
        // registry rebuilt after it, and every resolve would keep answering with it.
        Resolver.clearCache();

        consoleLog(
            `Reloaded the configuration in ${Date.now() - started}ms`
            + (failed.length ? ` — except: ${failed.join(', ')}` : ''),
        );
    }
}

export default ConfigurationReloadService;
