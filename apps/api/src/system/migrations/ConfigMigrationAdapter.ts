import * as Path from 'path';
import { fileURLToPath } from 'node:url';
import type MigrationAdapter from './MigrationAdapter.js';
import type { IMigrationOperationParams, MigrationAction } from 'herp-types';
import FileAdapter from '../../adapters/FileAdapter.js';
import * as configs from '../../serverconfig/index.js';
import type { ConfigOperationContext } from './configOperations/index.js';
import * as ops from './configOperations/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);


// Maps ensure* actions to their hasChanges function
const HAS_CHANGES_MAP: Record<string, (ctx: ConfigOperationContext, params: IMigrationOperationParams) => Promise<boolean>> = {
    ensureBundle: ops.hasBundleChanges,
    ensureEntity: ops.hasEntityChanges,
    ensureField: ops.hasFieldChanges,
    ensureFieldInEntity: ops.hasFieldInEntityChanges,
    ensureForm: ops.hasFormChanges,
    ensureView: ops.hasViewChanges,
    ensureDisplay: ops.hasDisplayChanges,
    ensureDashboard: ops.hasDashboardChanges,
    ensureAssetType: ops.hasAssetTypeChanges,
    ensureMenu: ops.hasMenuChanges,
    ensurePersona: ops.hasPersonaChanges,
    ensureLayout: ops.hasLayoutChanges,
    ensureFieldWidget: ops.hasFieldWidgetChanges,
    ensureTimeline: ops.hasTimelineChanges,
    ensureWorkflow: ops.hasWorkflowChanges,
    ensureTranslation: ops.hasTranslationChanges,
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
        'ensureForm', 'removeForm',
        'ensureView', 'removeView',
        'ensureDisplay', 'removeDisplay',
        'ensureDashboard', 'removeDashboard',
        'ensureAssetType', 'removeAssetType',
        'ensureFieldWidget', 'removeFieldWidget',
        'ensureTimeline', 'removeTimeline',
        'ensureWorkflow', 'removeWorkflow',
        'ensureTranslation', 'removeTranslation',
    ]);

    constructor(configurationsPath?: string) {
        this._configurationsPath = configurationsPath
            ?? Path.join(__dirname, '/../../../', configs.getConfigurationManagement().path);
    }


    public supports(action: MigrationAction): boolean {
        return ConfigMigrationAdapter.SUPPORTED_ACTIONS.has(action);
    }


    private get _ctx(): ConfigOperationContext {
        return {
            configurationsPath: this._configurationsPath,
            fileAdapter: this._fileAdapter,
        };
    }


    // ── Change Detection ──────────────────────────────────────────────

    public async hasChanges(action: MigrationAction, params: IMigrationOperationParams): Promise<boolean> {
        const checker = HAS_CHANGES_MAP[action];
        if (checker) {
            return checker(this._ctx, params);
        }
        // Non-ensure actions (create, add, remove, rename, etc.) always produce changes
        return true;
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
