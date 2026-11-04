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
 * actions of the config types in ConfigTypeRegistry are supported, run (`run`) and classified
 * through the registry's generic operations; the entity and field instructions keep their methods
 * below, and they and the removes of an entity or a field keep their detectors.
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);


// Maps the actions no descriptor answers to the function that says what they would do: docking a
// field into an entity, and removing or renaming an entity or a field. Instruction detectors:
// `unchanged` = the end state is already reached. What makes a *retried* migration — config half
// applied, a later step failed — skippable instead of a re-execution that throws over its own success.
const CHANGE_KIND_MAP: Record<string, (ctx: ConfigOperationContext, params: IMigrationOperationParams) => Promise<ConfigChangeKind>> = {
    ensureFieldInEntity: ops.fieldInEntityChangeKind,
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
        'createEntity', 'renameEntity',
        'ensureFieldInEntity', 'addField', 'renameField', 'changeFieldType', 'setDefault',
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


    // ── Entity Instructions ────────────────────────────────────────────

    public async createEntity(params: IMigrationOperationParams): Promise<void> {
        return ops.createEntity(this._ctx, params);
    }

    public async renameEntity(params: IMigrationOperationParams): Promise<void> {
        return ops.renameEntity(this._ctx, params);
    }


    // ── Field Instructions ─────────────────────────────────────────────

    public async ensureFieldInEntity(params: IMigrationOperationParams): Promise<void> {
        return ops.ensureFieldInEntity(this._ctx, params);
    }

    public async addField(params: IMigrationOperationParams): Promise<void> {
        return ops.addField(this._ctx, params);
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
}

export default ConfigMigrationAdapter;
