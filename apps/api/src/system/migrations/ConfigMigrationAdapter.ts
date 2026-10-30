import * as Path from 'path';
import { fileURLToPath } from 'node:url';
import type MigrationAdapter from './MigrationAdapter.js';
import type { IMigrationOperationParams, MigrationAction , ConfigChangeKind } from 'herp-types';
import FileAdapter from '../../adapters/FileAdapter.js';
import * as configs from '../../serverconfig/index.js';
import type { ConfigOperationContext } from './configOperations/index.js';
import * as ops from './configOperations/index.js';
import ConfigTypeRegistry from '../configTypes/ConfigTypeRegistry.js';
import { changeKindOf, ensureConfig, removeConfig } from '../configTypes/configTypeOperations.js';

/**
 * @file The migration adapter of the configuration tree: writes the ymls of every `ensure<Type>` /
 * `remove<Type>` and of the entity and field instructions, and says what each would change. The
 * actions of a config type registered in ConfigTypeRegistry are supported, run (`run`) and
 * classified through the registry's generic operations first; every other action keeps its method
 * and its detector below.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);


// Maps ensure* actions to the function that says what they would do
const CHANGE_KIND_MAP: Record<string, (ctx: ConfigOperationContext, params: IMigrationOperationParams) => Promise<ConfigChangeKind>> = {
    ensureBundle: ops.bundleChangeKind,
    ensureEntity: ops.entityChangeKind,
    ensureField: ops.fieldChangeKind,
    ensureFieldInEntity: ops.fieldInEntityChangeKind,
    ensureForm: ops.formChangeKind,
    ensureView: ops.viewChangeKind,
    ensureDisplay: ops.displayChangeKind,
    ensureDashboard: ops.dashboardChangeKind,
    ensureAssetType: ops.assetTypeChangeKind,
    ensureMenu: ops.menuChangeKind,
    ensurePersona: ops.personaChangeKind,
    ensureLayout: ops.layoutChangeKind,
    ensureLayoutEmbedded: ops.layoutEmbeddedChangeKind,
    ensureFieldWidgetType: ops.fieldWidgetTypeChangeKind,
    ensureFieldWidget: ops.fieldWidgetChangeKind,
    ensureTimeline: ops.timelineChangeKind,
    ensureWorkflow: ops.workflowChangeKind,
    ensureTranslation: ops.translationChangeKind,
    // Instruction detectors: `unchanged` = the end state is already reached. What makes a *retried*
    // migration — config half applied, a later step failed — skippable instead of a re-execution
    // that throws over its own success.
    removeEntity: ops.removeEntityChangeKind,
    renameEntity: ops.renameEntityChangeKind,
    removeField: ops.removeFieldChangeKind,
    renameField: ops.renameFieldChangeKind,
};


/**
 * Migration adapter that modifies YAML configuration files (entities and fields).
 * Runs before ConfigurationService loads, so it works directly with the filesystem.
 */
class ConfigMigrationAdapter implements MigrationAdapter {

    public readonly name = 'config';
    private _configurationsPath: string;
    private _fileAdapter = FileAdapter.getInstance();

    private static readonly SUPPORTED_ACTIONS: Set<MigrationAction> = new Set([
        'ensureBundle', 'removeBundle',
        'ensureEntity', 'createEntity', 'removeEntity', 'renameEntity',
        'ensureField', 'ensureFieldInEntity', 'addField', 'removeField', 'renameField',
        'changeFieldType', 'setDefault',
        'ensureMenu', 'removeMenu',
        'ensurePersona', 'removePersona',
        'ensureLayout', 'removeLayout',
        'ensureLayoutEmbedded', 'removeLayoutEmbedded',
        'ensureForm', 'removeForm',
        'ensureView', 'removeView',
        'ensureDisplay', 'removeDisplay',
        'ensureDashboard', 'removeDashboard',
        'ensureAssetType', 'removeAssetType',
        'ensureFieldWidgetType', 'removeFieldWidgetType',
        'ensureFieldWidget', 'removeFieldWidget',
        'ensureTimeline', 'removeTimeline',
        'ensureWorkflow', 'removeWorkflow',
        'ensureTranslation', 'removeTranslation',
    ]);

    constructor(configurationsPath?: string) {
        this._configurationsPath = configurationsPath
            ?? Path.join(__dirname, '/../../../', configs.getConfigurationManagement().path);
    }


    /** A registered config type's `ensure<Type>` / `remove<Type>`, else the actions implemented below. */
    public supports(action: MigrationAction): boolean {
        return ConfigTypeRegistry.getInstance().operationFor(action) !== undefined
            || ConfigMigrationAdapter.SUPPORTED_ACTIONS.has(action);
    }


    /**
     * The `ensure<Type>` / `remove<Type>` of a config type registered in ConfigTypeRegistry, through
     * the generic operations its descriptor drives. The executor hands nothing else to `run` — every
     * other action goes to the method named like it — so any other action has no implementation here.
     */
    public async run(action: MigrationAction, params: IMigrationOperationParams): Promise<void> {
        const operation = ConfigTypeRegistry.getInstance().operationFor(action);
        if (!operation) {
            throw new Error(`Adapter "${this.name}" claims to support "${action}" but has no implementation`);
        }
        const write = operation.verb === 'ensure' ? ensureConfig : removeConfig;
        return write(this._ctx, operation.descriptor, params);
    }


    private get _ctx(): ConfigOperationContext {
        return {
            configurationsPath: this._configurationsPath,
            fileAdapter: this._fileAdapter,
        };
    }


    // ── Change Detection ──────────────────────────────────────────────

    public async changeKind(action: MigrationAction, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
        // A registered type's ensure is answered by its descriptor. Its remove keeps the detector
        // below where one exists (removeEntity, removeField), like every unregistered action.
        const operation = ConfigTypeRegistry.getInstance().operationFor(action);
        if (operation?.verb === 'ensure') {
            return changeKindOf(this._ctx, operation.descriptor, params);
        }
        const checker = CHANGE_KIND_MAP[action];
        if (checker) {
            return checker(this._ctx, params);
        }
        // The remaining instructions (create, add, changeFieldType, …) are not idempotent
        // descriptions of a target state and carry no detector — each does something by
        // definition, so the safe claim is that it will.
        return 'update';
    }


    // ── Bundle Operations ──────────────────────────────────────────────

    public async ensureBundle(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureBundle(this._ctx, params);
    }

    public async removeBundle(params: IMigrationOperationParams): Promise<void> {
        return ops.removeBundle(this._ctx, params);
    }


    // ── Entity Operations ──────────────────────────────────────────────

    public async ensureEntity(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureEntity(this._ctx, params);
    }

    public async createEntity(params: IMigrationOperationParams): Promise<void> {
        return ops.createEntity(this._ctx, params);
    }

    public async removeEntity(params: IMigrationOperationParams): Promise<void> {
        return ops.removeEntity(this._ctx, params);
    }

    public async renameEntity(params: IMigrationOperationParams): Promise<void> {
        return ops.renameEntity(this._ctx, params);
    }


    // ── Field Operations ───────────────────────────────────────────────

    public async ensureField(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureField(this._ctx, params);
    }

    public async ensureFieldInEntity(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureFieldInEntity(this._ctx, params);
    }

    public async addField(params: IMigrationOperationParams): Promise<void> {
        return ops.addField(this._ctx, params);
    }

    public async removeField(params: IMigrationOperationParams): Promise<void> {
        return ops.removeField(this._ctx, params);
    }

    public async renameField(params: IMigrationOperationParams): Promise<void> {
        return ops.renameField(this._ctx, params);
    }

    public async changeFieldType(params: IMigrationOperationParams): Promise<void> {
        return ops.changeFieldType(this._ctx, params);
    }

    public async setDefault(params: IMigrationOperationParams): Promise<void> {
        return ops.setDefault(this._ctx, params);
    }


    // ── Menu Operations ─────────────────────────────────────────────────

    public async ensureMenu(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureMenu(this._ctx, params);
    }

    public async removeMenu(params: IMigrationOperationParams): Promise<void> {
        return ops.removeMenu(this._ctx, params);
    }


    // ── Persona Operations ────────────────────────────────────────────

    public async ensurePersona(params: IMigrationOperationParams): Promise<void> {
        return ops.ensurePersona(this._ctx, params);
    }

    public async removePersona(params: IMigrationOperationParams): Promise<void> {
        return ops.removePersona(this._ctx, params);
    }


    // ── Layout Operations ──────────────────────────────────────────────

    public async ensureLayout(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureLayout(this._ctx, params);
    }

    public async removeLayout(params: IMigrationOperationParams): Promise<void> {
        return ops.removeLayout(this._ctx, params);
    }


    // ── LayoutEmbedded Operations ─────────────────────────────────────

    public async ensureLayoutEmbedded(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureLayoutEmbedded(this._ctx, params);
    }

    public async removeLayoutEmbedded(params: IMigrationOperationParams): Promise<void> {
        return ops.removeLayoutEmbedded(this._ctx, params);
    }


    // ── FieldWidgetType Operations (app-provided widget types) ────────

    public async ensureFieldWidgetType(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureFieldWidgetType(this._ctx, params);
    }

    public async removeFieldWidgetType(params: IMigrationOperationParams): Promise<void> {
        return ops.removeFieldWidgetType(this._ctx, params);
    }


    // ── Form Operations ───────────────────────────────────────────────

    public async ensureForm(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureForm(this._ctx, params);
    }

    public async removeForm(params: IMigrationOperationParams): Promise<void> {
        return ops.removeForm(this._ctx, params);
    }


    // ── View Operations ───────────────────────────────────────────────

    public async ensureView(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureView(this._ctx, params);
    }

    public async removeView(params: IMigrationOperationParams): Promise<void> {
        return ops.removeView(this._ctx, params);
    }


    // ── Display Operations ────────────────────────────────────────────

    public async ensureDisplay(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureDisplay(this._ctx, params);
    }

    public async removeDisplay(params: IMigrationOperationParams): Promise<void> {
        return ops.removeDisplay(this._ctx, params);
    }


    // ── Dashboard Operations ──────────────────────────────────────────

    public async ensureDashboard(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureDashboard(this._ctx, params);
    }

    public async removeDashboard(params: IMigrationOperationParams): Promise<void> {
        return ops.removeDashboard(this._ctx, params);
    }


    // ── AssetType Operations ──────────────────────────────────────────

    public async ensureAssetType(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureAssetType(this._ctx, params);
    }

    public async removeAssetType(params: IMigrationOperationParams): Promise<void> {
        return ops.removeAssetType(this._ctx, params);
    }


    // ── FieldWidget Operations ─────────────────────────────────────────

    public async ensureFieldWidget(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureFieldWidget(this._ctx, params);
    }

    public async removeFieldWidget(params: IMigrationOperationParams): Promise<void> {
        return ops.removeFieldWidget(this._ctx, params);
    }


    // ── Timeline Operations ────────────────────────────────────────────

    public async ensureTimeline(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureTimeline(this._ctx, params);
    }

    public async removeTimeline(params: IMigrationOperationParams): Promise<void> {
        return ops.removeTimeline(this._ctx, params);
    }


    // ── Workflow Operations ────────────────────────────────────────────

    public async ensureWorkflow(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureWorkflow(this._ctx, params);
    }

    public async removeWorkflow(params: IMigrationOperationParams): Promise<void> {
        return ops.removeWorkflow(this._ctx, params);
    }


    // ── Translation Operations ─────────────────────────────────────────

    public async ensureTranslation(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureTranslation(this._ctx, params);
    }


    public async removeTranslation(params: IMigrationOperationParams): Promise<void> {
        return ops.removeTranslation(this._ctx, params);
    }
}

export default ConfigMigrationAdapter;
