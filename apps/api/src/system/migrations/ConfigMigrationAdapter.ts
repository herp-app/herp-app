import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import { fileURLToPath } from 'node:url';
import type MigrationAdapter from './MigrationAdapter.js';
import type { IMigrationOperationParams, MigrationAction } from 'herp-types';
import { generateNewId } from '../utils/idProvider/IdProvider.js';
import { consoleLog } from '../utils/helper.js';
import FileAdapter, { FileData } from '../../adapters/FileAdapter.js';
import * as configs from '../../serverconfig/index.js';
import { pluralizeType } from '../configurations/ConfigurationDAO.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);


interface EntityConfig {
    _hid: string;
    type: 'entity';
    bundle: string;
    name: string;
    label: string;
    description?: string;
    fields: Record<string, string>;
}

interface FieldConfig {
    _hid: string;
    type: 'field';
    fieldType: string;
    bundle: string;
    name: string;
    label: string;
    optional?: boolean;
    defaultValue?: unknown;
    [key: string]: unknown;
}

interface BundleConfig {
    _hid: string;
    type: 'bundle';
    name: string;
    label: string;
    description?: string;
    icon?: string;
    color?: string;
}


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
        'ensureField', 'addField', 'removeField', 'renameField',
        'changeFieldType', 'setDefault',
        'ensureMenu', 'removeMenu',
        'ensurePersona', 'removePersona',
        'ensureLayout', 'removeLayout',
        'ensureForm', 'removeForm',
        'ensureView', 'removeView',
        'ensureDisplay', 'removeDisplay',
        'ensureFieldWidget', 'removeFieldWidget',
    ]);

    constructor(configurationsPath?: string) {
        this._configurationsPath = configurationsPath
            ?? Path.join(__dirname, '/../../../', configs.getConfigurationManagement().path);
    }


    public supports(action: MigrationAction): boolean {
        return ConfigMigrationAdapter.SUPPORTED_ACTIONS.has(action);
    }


    // ── Bundle Operations ──────────────────────────────────────────────


    public async ensureBundle(params: IMigrationOperationParams): Promise<void> {
        const { name, label, description, _hid } = params;

        const bundleFile = await this._fileAdapter.findFile<BundleConfig>(
            this._configurationsPath,
            { type: 'bundle', name },
        );

        if (bundleFile) {
            // Update existing bundle
            const data = bundleFile.data;
            if (label !== undefined) data.label = label as string;
            if (description !== undefined) data.description = description;
            if (params.icon !== undefined) data.icon = params.icon as string;
            if (params.color !== undefined) data.color = params.color as string;
            await this._writeYaml(bundleFile.fullPath, data);
            consoleLog(`Updated bundle "${name}"`);
            return;
        }

        // Create new bundle
        const hid = (_hid as string) || generateNewId('Bundle').toString();
        const bundleData: BundleConfig = {
            _hid: hid,
            type: 'bundle',
            name: name as string,
            label: (label || name) as string,
        };
        if (description) bundleData.description = description;
        if (params.icon) bundleData.icon = params.icon as string;
        if (params.color) bundleData.color = params.color as string;

        const bundleDirPath = Path.join(this._configurationsPath, name as string);
        await Fs.promises.mkdir(bundleDirPath, { recursive: true });

        const filePath = Path.join(bundleDirPath, `${name}.bundle.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(bundleData));
        consoleLog(`Created bundle "${name}"`);
    }


    public async removeBundle(params: IMigrationOperationParams): Promise<void> {
        const { name } = params;

        const bundleFile = await this._fileAdapter.findFile<BundleConfig>(
            this._configurationsPath,
            { type: 'bundle', name },
        );

        if (!bundleFile) {
            throw new Error(`Bundle "${name}" not found`);
        }

        await Fs.promises.unlink(bundleFile.fullPath);
        consoleLog(`Removed bundle "${name}"`);
    }


    // ── Entity Operations ──────────────────────────────────────────────


    public async ensureEntity(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle, label, description } = params;
        const bundleHid = await this._ensureBundle(bundle);

        const existing = await this._findEntity(name, bundleHid);
        if (existing) {
            consoleLog(`Entity "${name}" already exists in bundle "${bundle}", skipping`);
            return;
        }

        await this._createEntityFile(name, bundle, bundleHid, label || name, description, params._hid as string);
    }


    public async createEntity(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle, label, description } = params;
        const bundleHid = await this._ensureBundle(bundle);

        const existing = await this._findEntity(name, bundleHid);
        if (existing) {
            throw new Error(`Entity "${name}" already exists in bundle "${bundle}"`);
        }

        await this._createEntityFile(name, bundle, bundleHid, label || name, description, params._hid as string);
    }


    public async removeEntity(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle } = params;
        const bundleHid = await this._findBundleHid(bundle);
        const entityFile = await this._findEntity(name, bundleHid);
        if (!entityFile) {
            throw new Error(`Entity "${name}" not found in bundle "${bundle}"`);
        }

        await Fs.promises.unlink(entityFile.fullPath);
        consoleLog(`Removed entity "${name}" from bundle "${bundle}"`);
    }


    public async renameEntity(params: IMigrationOperationParams): Promise<void> {
        const { from, to, bundle, label } = params;
        const entityName = from || params.name;
        const bundleHid = await this._findBundleHid(bundle);
        const entityFile = await this._findEntity(entityName, bundleHid);
        if (!entityFile) {
            throw new Error(`Entity "${entityName}" not found in bundle "${bundle}"`);
        }

        const entity = entityFile.data as EntityConfig;
        entity.name = to;
        if (label) entity.label = label;

        await this._writeYaml(entityFile.fullPath, entity);
        consoleLog(`Renamed entity "${entityName}" to "${to}" in bundle "${bundle}"`);
    }


    // ── Field Operations ───────────────────────────────────────────────


    public async ensureField(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle, fieldType, label } = params;
        const bundleHid = await this._findBundleHid(bundle);

        // Standalone field creation (no entity context)
        if (!entity) {
            await this._ensureStandaloneField(name, fieldType, bundle, bundleHid, label || name, params);
            return;
        }

        const entityFile = await this._findEntity(entity, bundleHid);
        if (!entityFile) {
            throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
        }

        const entityData = entityFile.data as EntityConfig;
        if (entityData.fields?.[name]) {
            consoleLog(`Field "${name}" already exists on entity "${entity}", skipping`);
            return;
        }

        await this._addFieldToEntity(entityFile, name, fieldType, bundle, bundleHid, label || name, params);
    }


    public async addField(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle, fieldType, label } = params;
        const bundleHid = await this._findBundleHid(bundle);
        const entityFile = await this._findEntity(entity, bundleHid);
        if (!entityFile) {
            throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
        }

        const entityData = entityFile.data as EntityConfig;
        if (entityData.fields?.[name]) {
            throw new Error(`Field "${name}" already exists on entity "${entity}"`);
        }

        await this._addFieldToEntity(entityFile, name, fieldType, bundle, bundleHid, label || name, params);
    }


    public async removeField(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle } = params;
        const bundleHid = await this._findBundleHid(bundle);
        const entityFile = await this._findEntity(entity, bundleHid);
        if (!entityFile) {
            throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
        }

        const entityData = entityFile.data as EntityConfig;
        const fieldHid = entityData.fields?.[name];
        if (!fieldHid) {
            throw new Error(`Field "${name}" not found on entity "${entity}"`);
        }

        // Remove from entity
        delete entityData.fields[name];
        await this._writeEntityBack(entityFile);

        // Delete field file
        const fieldFile = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'field', _hid: fieldHid },
        );
        if (fieldFile) {
            await Fs.promises.unlink(fieldFile.fullPath);
            consoleLog(`Removed field file for "${name}"`);
        }

        consoleLog(`Removed field "${name}" from entity "${entity}"`);
    }


    public async renameField(params: IMigrationOperationParams): Promise<void> {
        const { entity, from, to, bundle, label } = params;
        const bundleHid = await this._findBundleHid(bundle);
        const entityFile = await this._findEntity(entity, bundleHid);
        if (!entityFile) {
            throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
        }

        const entityData = entityFile.data as EntityConfig;
        const fieldHid = entityData.fields?.[from];
        if (!fieldHid) {
            throw new Error(`Field "${from}" not found on entity "${entity}"`);
        }
        if (entityData.fields[to]) {
            throw new Error(`Field "${to}" already exists on entity "${entity}"`);
        }

        // Update field YAML
        const fieldFile = await this._fileAdapter.findFile<FieldConfig>(
            this._configurationsPath,
            { type: 'field', _hid: fieldHid },
        );
        if (fieldFile) {
            fieldFile.data.name = to;
            if (label) fieldFile.data.label = label;
            await this._writeYaml(fieldFile.fullPath, fieldFile.data);
        }

        // Update entity fields map
        delete entityData.fields[from];
        entityData.fields[to] = fieldHid;
        await this._writeEntityBack(entityFile);

        consoleLog(`Renamed field "${from}" to "${to}" on entity "${entity}"`);
    }


    public async changeFieldType(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle, to, from } = params;
        const bundleHid = await this._findBundleHid(bundle);
        const entityFile = await this._findEntity(entity, bundleHid);
        if (!entityFile) {
            throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
        }

        const entityData = entityFile.data as EntityConfig;
        const fieldHid = entityData.fields?.[name];
        if (!fieldHid) {
            throw new Error(`Field "${name}" not found on entity "${entity}"`);
        }

        // Find and update field
        const fieldFile = await this._fileAdapter.findFile<FieldConfig>(
            this._configurationsPath,
            { type: 'field', _hid: fieldHid },
        );
        if (!fieldFile) {
            throw new Error(`Field file not found for "${name}" (_hid: ${fieldHid})`);
        }

        if (from && fieldFile.data.fieldType !== from) {
            throw new Error(
                `Expected field "${name}" to have type "${from}" but found "${fieldFile.data.fieldType}"`,
            );
        }

        // Generate new HID with new type prefix
        const newHid = generateNewId(`Field__${to}`).toString();
        fieldFile.data.fieldType = to;
        fieldFile.data._hid = newHid;
        await this._writeYaml(fieldFile.fullPath, fieldFile.data);

        // Update entity reference
        entityData.fields[name] = newHid;
        await this._writeEntityBack(entityFile);

        consoleLog(`Changed field "${name}" type from "${from || fieldFile.data.fieldType}" to "${to}"`);
    }


    public async setDefault(params: IMigrationOperationParams): Promise<void> {
        const { entity, name, bundle } = params;
        const defaultValue = params.default;
        const bundleHid = await this._findBundleHid(bundle);
        const entityFile = await this._findEntity(entity, bundleHid);
        if (!entityFile) {
            throw new Error(`Entity "${entity}" not found in bundle "${bundle}"`);
        }

        const entityData = entityFile.data as EntityConfig;
        const fieldHid = entityData.fields?.[name];
        if (!fieldHid) {
            throw new Error(`Field "${name}" not found on entity "${entity}"`);
        }

        const fieldFile = await this._fileAdapter.findFile<FieldConfig>(
            this._configurationsPath,
            { type: 'field', _hid: fieldHid },
        );
        if (!fieldFile) {
            throw new Error(`Field file not found for "${name}" (_hid: ${fieldHid})`);
        }

        fieldFile.data.defaultValue = defaultValue;
        await this._writeYaml(fieldFile.fullPath, fieldFile.data);

        consoleLog(`Set default value for field "${name}" on entity "${entity}"`);
    }


    // ── Menu Operations ─────────────────────────────────────────────────


    public async ensureMenu(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle, label } = params;

        const existing = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'menu', name },
        );

        if (existing) {
            // Update existing menu
            const data = existing.data as Record<string, unknown>;
            if (label !== undefined) data.label = label;
            if (params.icon !== undefined) data.icon = params.icon;
            if (params.parent !== undefined) data.parent = params.parent;
            if (params.weight !== undefined) data.weight = params.weight;
            if (params.action !== undefined) data.action = params.action;
            if (params.hiddenInLeftSidebar !== undefined) data.hiddenInLeftSidebar = params.hiddenInLeftSidebar;
            if (params.tooltip !== undefined) data.tooltip = params.tooltip;
            if (params.deleted !== undefined) data.deleted = params.deleted;
            await this._fileAdapter.writeFile(
                data,
                existing.path,
                existing.filename,
                existing.fileFormat,
                ['name', 'type'],
            );
            consoleLog(`Updated menu "${name}"`);
            return;
        }

        // Create new menu — use bundleHid from params if provided, otherwise look up
        const bundleHid = (params.bundleHid as string) ?? await this._findBundleHid(bundle);
        const hid = (params._hid as string) || generateNewId('Menu').toString();
        const menuData: Record<string, unknown> = {
            _hid: hid,
            type: 'menu',
            bundle: bundleHid,
            name: name as string,
            label: (label || name) as string,
            weight: params.weight ?? 0,
            action: params.action ?? {},
        };
        if (params.icon) menuData.icon = params.icon;
        if (params.parent) menuData.parent = params.parent;
        if (params.hiddenInLeftSidebar) menuData.hiddenInLeftSidebar = params.hiddenInLeftSidebar;
        if (params.tooltip) menuData.tooltip = params.tooltip;

        // bundle param is the directory name
        const dirPath = Path.join(this._configurationsPath, bundle as string, pluralizeType('menu'));
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const filePath = Path.join(dirPath, `${name}.menu.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(menuData));
        consoleLog(`Created menu "${name}" in bundle "${bundle}"`);
    }


    public async removeMenu(params: IMigrationOperationParams): Promise<void> {
        const { name } = params;

        const menuFile = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'menu', name },
        );

        if (!menuFile) {
            throw new Error(`Menu "${name}" not found`);
        }

        // Soft-delete: set deleted flag
        const data = menuFile.data as Record<string, unknown>;
        data.deleted = true;
        await this._fileAdapter.writeFile(
            data,
            menuFile.path,
            menuFile.filename,
            menuFile.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Deleted menu "${name}"`);
    }


    // ── Persona Operations ────────────────────────────────────────────


    public async ensurePersona(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle, label } = params;

        const existing = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'persona', name },
        );

        if (existing) {
            // Update existing persona
            const data = existing.data as Record<string, unknown>;
            if (label !== undefined) data.label = label;
            if (params.icon !== undefined) data.icon = params.icon;
            if (params.color !== undefined) data.color = params.color;
            if (params.primaryMenu !== undefined) data.primaryMenu = params.primaryMenu;
            if (params.weight !== undefined) data.weight = params.weight;
            if (params.deleted !== undefined) data.deleted = params.deleted;
            await this._fileAdapter.writeFile(
                data,
                existing.path,
                existing.filename,
                existing.fileFormat,
                ['name', 'type'],
            );
            consoleLog(`Updated persona "${name}"`);
            return;
        }

        // Create new persona — use bundleHid from params if provided, otherwise look up
        const bundleHid = (params.bundleHid as string) ?? await this._findBundleHid(bundle);
        const hid = (params._hid as string) || generateNewId('Persona').toString();
        const personaData: Record<string, unknown> = {
            _hid: hid,
            type: 'persona',
            bundle: bundleHid,
            name: name as string,
            label: (label || name) as string,
            weight: params.weight ?? 0,
        };
        if (params.icon) personaData.icon = params.icon;
        if (params.color) personaData.color = params.color;
        if (params.primaryMenu) personaData.primaryMenu = params.primaryMenu;

        // bundle param is the directory name
        const dirPath = Path.join(this._configurationsPath, bundle as string, pluralizeType('persona'));
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const filePath = Path.join(dirPath, `${name}.persona.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(personaData));
        consoleLog(`Created persona "${name}" in bundle "${bundle}"`);
    }


    public async removePersona(params: IMigrationOperationParams): Promise<void> {
        const { name } = params;

        const personaFile = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'persona', name },
        );

        if (!personaFile) {
            throw new Error(`Persona "${name}" not found`);
        }

        // Soft-delete: set deleted flag
        const data = personaFile.data as Record<string, unknown>;
        data.deleted = true;
        await this._fileAdapter.writeFile(
            data,
            personaFile.path,
            personaFile.filename,
            personaFile.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Deleted persona "${name}"`);
    }


    // ── Layout Operations ──────────────────────────────────────────────


    public async ensureLayout(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle } = params;

        const existing = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'layout', name },
        );

        if (existing) {
            // Update existing layout
            const data = existing.data as Record<string, unknown>;
            if (params.label !== undefined) data.label = params.label;
            if (params.root !== undefined) data.root = params.root;
            await this._fileAdapter.writeFile(
                data,
                existing.path,
                existing.filename,
                existing.fileFormat,
                ['name', 'type'],
            );
            consoleLog(`Updated layout "${name}"`);
            return;
        }

        // Create new layout
        const bundleHid = (params.bundleHid as string) ?? await this._findBundleHid(bundle);
        const hid = (params._hid as string) || generateNewId('Layout').toString();
        const layoutData: Record<string, unknown> = {
            _hid: hid,
            type: 'layout',
            bundle: bundleHid,
            name: name as string,
            label: (params.label || name) as string,
        };
        if (params.root) layoutData.root = params.root;

        const dirPath = Path.join(this._configurationsPath, bundle as string, pluralizeType('layout'));
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const filePath = Path.join(dirPath, `${name}.layout.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(layoutData));
        consoleLog(`Created layout "${name}" in bundle "${bundle}"`);
    }


    public async removeLayout(params: IMigrationOperationParams): Promise<void> {
        const { name } = params;

        const layoutFile = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'layout', name },
        );

        if (!layoutFile) {
            throw new Error(`Layout "${name}" not found`);
        }

        await Fs.promises.unlink(layoutFile.fullPath);
        consoleLog(`Removed layout "${name}"`);
    }


    // ── FieldWidget Operations ─────────────────────────────────────────


    public async ensureFieldWidget(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle, label } = params;

        const existing = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'fieldWidget', name },
        );

        if (existing) {
            const data = existing.data as Record<string, unknown>;
            if (label !== undefined) data.label = label;
            if (params.description !== undefined) data.description = params.description;
            if (params.widgetType !== undefined) data.widgetType = params.widgetType;
            if (params.forField !== undefined) data.forField = params.forField;
            if (params.configuration !== undefined) data.configuration = params.configuration;
            if (params.deleted !== undefined) data.deleted = params.deleted;
            await this._fileAdapter.writeFile(
                data,
                existing.path,
                existing.filename,
                existing.fileFormat,
                ['name', 'type'],
            );
            consoleLog(`Updated fieldWidget "${name}"`);
            return;
        }

        const bundleHid = (params.bundleHid as string) ?? await this._findBundleHid(bundle);
        const hid = (params._hid as string) || generateNewId('FieldWidget').toString();
        const widgetData: Record<string, unknown> = {
            _hid: hid,
            type: 'fieldWidget',
            bundle: bundleHid,
            name: name as string,
            label: (label || name) as string,
        };
        if (params.description) widgetData.description = params.description;
        if (params.widgetType) widgetData.widgetType = params.widgetType;
        if (params.forField) widgetData.forField = params.forField;
        if (params.configuration) widgetData.configuration = params.configuration;

        const dirPath = Path.join(this._configurationsPath, bundle as string, pluralizeType('fieldWidget'));
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const filePath = Path.join(dirPath, `${name}.fieldWidget.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(widgetData));
        consoleLog(`Created fieldWidget "${name}" in bundle "${bundle}"`);
    }


    public async removeFieldWidget(params: IMigrationOperationParams): Promise<void> {
        const { name } = params;

        const widgetFile = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'fieldWidget', name },
        );

        if (!widgetFile) {
            throw new Error(`FieldWidget "${name}" not found`);
        }

        const data = widgetFile.data as Record<string, unknown>;
        data.deleted = true;
        await this._fileAdapter.writeFile(
            data,
            widgetFile.path,
            widgetFile.filename,
            widgetFile.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Deleted fieldWidget "${name}"`);
    }


    // ── Display Operations ────────────────────────────────────────────


    public async ensureDisplay(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle, label } = params;

        const existing = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'display', name },
        );

        if (existing) {
            const data = existing.data as Record<string, unknown>;
            if (label !== undefined) data.label = label;
            if (params.description !== undefined) data.description = params.description;
            if (params.entity !== undefined) data.entity = params.entity;
            if (params.layouts !== undefined) data.layouts = params.layouts;
            if (params.deleted !== undefined) data.deleted = params.deleted;
            await this._fileAdapter.writeFile(
                data,
                existing.path,
                existing.filename,
                existing.fileFormat,
                ['name', 'type'],
            );
            consoleLog(`Updated display "${name}"`);
            return;
        }

        const bundleHid = (params.bundleHid as string) ?? await this._findBundleHid(bundle);
        const hid = (params._hid as string) || generateNewId('Display').toString();
        const displayData: Record<string, unknown> = {
            _hid: hid,
            type: 'display',
            bundle: bundleHid,
            name: name as string,
            label: (label || name) as string,
        };
        if (params.description) displayData.description = params.description;
        if (params.entity) displayData.entity = params.entity;
        if (params.layouts) displayData.layouts = params.layouts;

        const dirPath = Path.join(this._configurationsPath, bundle as string, pluralizeType('display'));
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const filePath = Path.join(dirPath, `${name}.display.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(displayData));
        consoleLog(`Created display "${name}" in bundle "${bundle}"`);
    }


    public async removeDisplay(params: IMigrationOperationParams): Promise<void> {
        const { name } = params;

        const displayFile = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'display', name },
        );

        if (!displayFile) {
            throw new Error(`Display "${name}" not found`);
        }

        const data = displayFile.data as Record<string, unknown>;
        data.deleted = true;
        await this._fileAdapter.writeFile(
            data,
            displayFile.path,
            displayFile.filename,
            displayFile.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Deleted display "${name}"`);
    }


    // ── View Operations ───────────────────────────────────────────────


    public async ensureView(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle, label } = params;

        const existing = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'view', name },
        );

        if (existing) {
            const data = existing.data as Record<string, unknown>;
            if (label !== undefined) data.label = label;
            if (params.description !== undefined) data.description = params.description;
            if (params.entity !== undefined) data.entity = params.entity;
            if (params.viewType !== undefined) data.viewType = params.viewType;
            if (params.deleted !== undefined) data.deleted = params.deleted;
            await this._fileAdapter.writeFile(
                data,
                existing.path,
                existing.filename,
                existing.fileFormat,
                ['name', 'type'],
            );
            consoleLog(`Updated view "${name}"`);
            return;
        }

        const bundleHid = (params.bundleHid as string) ?? await this._findBundleHid(bundle);
        const hid = (params._hid as string) || generateNewId('View').toString();
        const viewData: Record<string, unknown> = {
            _hid: hid,
            type: 'view',
            bundle: bundleHid,
            name: name as string,
            label: (label || name) as string,
        };
        if (params.description) viewData.description = params.description;
        if (params.entity) viewData.entity = params.entity;
        if (params.viewType) viewData.viewType = params.viewType;

        const dirPath = Path.join(this._configurationsPath, bundle as string, pluralizeType('view'));
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const filePath = Path.join(dirPath, `${name}.view.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(viewData));
        consoleLog(`Created view "${name}" in bundle "${bundle}"`);
    }


    public async removeView(params: IMigrationOperationParams): Promise<void> {
        const { name } = params;

        const viewFile = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'view', name },
        );

        if (!viewFile) {
            throw new Error(`View "${name}" not found`);
        }

        const data = viewFile.data as Record<string, unknown>;
        data.deleted = true;
        await this._fileAdapter.writeFile(
            data,
            viewFile.path,
            viewFile.filename,
            viewFile.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Deleted view "${name}"`);
    }


    // ── Form Operations ───────────────────────────────────────────────


    public async ensureForm(params: IMigrationOperationParams): Promise<void> {
        const { name, bundle, label } = params;

        const existing = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'form', name },
        );

        if (existing) {
            // Update existing form
            const data = existing.data as Record<string, unknown>;
            if (label !== undefined) data.label = label;
            if (params.description !== undefined) data.description = params.description;
            if (params.entity !== undefined) data.entity = params.entity;
            if (params.layouts !== undefined) data.layouts = params.layouts;
            if (params.deleted !== undefined) data.deleted = params.deleted;
            await this._fileAdapter.writeFile(
                data,
                existing.path,
                existing.filename,
                existing.fileFormat,
                ['name', 'type'],
            );
            consoleLog(`Updated form "${name}"`);
            return;
        }

        // Create new form
        const bundleHid = (params.bundleHid as string) ?? await this._findBundleHid(bundle);
        const hid = (params._hid as string) || generateNewId('Form').toString();
        const formData: Record<string, unknown> = {
            _hid: hid,
            type: 'form',
            bundle: bundleHid,
            name: name as string,
            label: (label || name) as string,
        };
        if (params.description) formData.description = params.description;
        if (params.entity) formData.entity = params.entity;
        if (params.layouts) formData.layouts = params.layouts;

        const dirPath = Path.join(this._configurationsPath, bundle as string, pluralizeType('form'));
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const filePath = Path.join(dirPath, `${name}.form.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(formData));
        consoleLog(`Created form "${name}" in bundle "${bundle}"`);
    }


    public async removeForm(params: IMigrationOperationParams): Promise<void> {
        const { name } = params;

        const formFile = await this._fileAdapter.findFile(
            this._configurationsPath,
            { type: 'form', name },
        );

        if (!formFile) {
            throw new Error(`Form "${name}" not found`);
        }

        // Soft-delete: set deleted flag
        const data = formFile.data as Record<string, unknown>;
        data.deleted = true;
        await this._fileAdapter.writeFile(
            data,
            formFile.path,
            formFile.filename,
            formFile.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Deleted form "${name}"`);
    }


    // ── Private Helpers ────────────────────────────────────────────────


    /**
     * Ensures a bundle exists. Returns its _hid.
     * Creates the bundle YAML if it doesn't exist.
     */
    private async _ensureBundle(bundleName: string, bundleHid?: string): Promise<string> {
        const bundleFile = await this._fileAdapter.findFile<BundleConfig>(
            this._configurationsPath,
            { type: 'bundle', name: bundleName },
        );

        if (bundleFile) return bundleFile.data._hid;

        // Create bundle
        const hid = bundleHid || generateNewId('Bundle').toString();
        const bundleData: BundleConfig = {
            _hid: hid,
            type: 'bundle',
            name: bundleName,
            label: bundleName,
        };

        const bundleDirPath = Path.join(this._configurationsPath, bundleName);
        await Fs.promises.mkdir(bundleDirPath, { recursive: true });

        const filePath = Path.join(bundleDirPath, `${bundleName}.bundle.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(bundleData));
        consoleLog(`Created bundle "${bundleName}"`);

        return hid;
    }


    /**
     * Finds an existing bundle's _hid. Throws if bundle doesn't exist.
     */
    private async _findBundleHid(bundleName: string): Promise<string> {
        const bundleFile = await this._fileAdapter.findFile<BundleConfig>(
            this._configurationsPath,
            { type: 'bundle', name: bundleName },
        );
        if (!bundleFile) {
            throw new Error(`Bundle "${bundleName}" not found`);
        }
        return bundleFile.data._hid;
    }


    /**
     * Finds an entity by name and bundle _hid.
     */
    private async _findEntity(entityName: string, bundleHid: string): Promise<FileData<EntityConfig> | null> {
        return this._fileAdapter.findFile<EntityConfig>(
            this._configurationsPath,
            { type: 'entity', name: entityName, bundle: bundleHid },
        );
    }


    /**
     * Creates a new entity YAML file.
     */
    private async _createEntityFile(
        name: string,
        bundleName: string,
        bundleHid: string,
        label: string,
        description?: string,
        entityHid?: string,
    ): Promise<void> {
        const hid = entityHid || generateNewId('Entity').toString();
        const entityData: EntityConfig = {
            _hid: hid,
            type: 'entity',
            bundle: bundleHid,
            name,
            label,
            fields: {},
        };
        if (description) entityData.description = description;

        const dirPath = Path.join(this._configurationsPath, bundleName, pluralizeType('entity'));
        await Fs.promises.mkdir(dirPath, { recursive: true });

        const filePath = Path.join(dirPath, `${name}.entity.yml`);
        await Fs.promises.writeFile(filePath, yaml.dump(entityData));
        consoleLog(`Created entity "${name}" in bundle "${bundleName}"`);
    }


    /**
     * Creates or updates a standalone field YAML file (without entity linking).
     */
    private async _ensureStandaloneField(
        fieldName: string,
        fieldType: string,
        bundleName: string,
        bundleHid: string,
        label: string,
        params: IMigrationOperationParams,
    ): Promise<void> {
        const existingField = await this._fileAdapter.findFile<FieldConfig>(
            this._configurationsPath,
            { type: 'field', _hid: params._hid as string },
        );

        if (existingField) {
            // Update existing field
            const data = existingField.data;
            if (fieldType !== undefined) data.fieldType = fieldType;
            if (label !== undefined) data.label = label;
            if (params.optional !== undefined) data.optional = params.optional;
            if (params.default !== undefined) data.defaultValue = params.default;
            // Pass through any additional field-specific properties
            for (const [key, value] of Object.entries(params)) {
                if (!['entity', 'name', 'bundle', 'fieldType', 'label', 'optional', 'default', '_hid'].includes(key)) {
                    data[key] = value;
                }
            }
            await this._writeYaml(existingField.fullPath, data);
            consoleLog(`Updated field "${fieldName}"`);
            return;
        }

        // Create new field
        const fieldHid = (params._hid as string) || generateNewId(`Field__${fieldType}`).toString();
        const fieldData: FieldConfig = {
            _hid: fieldHid,
            type: 'field',
            fieldType,
            bundle: bundleHid,
            name: fieldName,
            label,
        };
        if (params.optional !== undefined) fieldData.optional = params.optional;
        if (params.default !== undefined) fieldData.defaultValue = params.default;

        const fieldDir = Path.join(this._configurationsPath, bundleName, pluralizeType('field'));
        await Fs.promises.mkdir(fieldDir, { recursive: true });

        const fieldFilePath = Path.join(fieldDir, `${fieldName}.field.yml`);
        await Fs.promises.writeFile(fieldFilePath, yaml.dump(fieldData));
        consoleLog(`Created standalone field "${fieldName}" in bundle "${bundleName}"`);
    }


    /**
     * Creates a field YAML file and adds the reference to the entity.
     */
    private async _addFieldToEntity(
        entityFile: FileData<EntityConfig>,
        fieldName: string,
        fieldType: string,
        bundleName: string,
        bundleHid: string,
        label: string,
        params: IMigrationOperationParams,
    ): Promise<void> {
        // Check if field YAML already exists (e.g. created by FieldService via ConfigurationDAO)
        const existingField = await this._fileAdapter.findFile<FieldConfig>(
            this._configurationsPath,
            { type: 'field', name: fieldName, bundle: bundleHid },
        );

        let fieldHid: string;

        if (existingField) {
            // Field file already exists - just use its _hid
            fieldHid = existingField.data._hid;
        } else {
            // Create new field YAML
            fieldHid = (params._hid as string) || generateNewId(`Field__${fieldType}`).toString();

            const fieldData: FieldConfig = {
                _hid: fieldHid,
                type: 'field',
                fieldType,
                bundle: bundleHid,
                name: fieldName,
                label,
            };
            if (params.optional !== undefined) fieldData.optional = params.optional;
            if (params.default !== undefined) fieldData.defaultValue = params.default;

            const fieldDir = Path.join(this._configurationsPath, bundleName, pluralizeType('field'));
            await Fs.promises.mkdir(fieldDir, { recursive: true });

            const fieldFilePath = Path.join(fieldDir, `${fieldName}.field.yml`);
            await Fs.promises.writeFile(fieldFilePath, yaml.dump(fieldData));
        }

        // Update entity reference
        const entityData = entityFile.data;
        if (!entityData.fields) entityData.fields = {};
        entityData.fields[fieldName] = fieldHid;
        await this._writeEntityBack(entityFile);

        consoleLog(`Added field "${fieldName}" (${fieldType}) to entity "${entityData.name}"`);
    }


    /**
     * Writes an entity config back to disk using FileAdapter.writeFile()
     * to correctly handle multi-document YAML files.
     */
    private async _writeEntityBack(entityFile: FileData<EntityConfig>): Promise<void> {
        await this._fileAdapter.writeFile(
            entityFile.data,
            entityFile.path,
            entityFile.filename,
            entityFile.fileFormat,
            ['bundle', 'name', 'type'],
        );
    }


    /**
     * Writes data to a YAML file (simple single-document write).
     */
    private async _writeYaml(filePath: string, data: unknown): Promise<void> {
        await Fs.promises.mkdir(Path.dirname(filePath), { recursive: true });
        await Fs.promises.writeFile(filePath, yaml.dump(data));
    }
}

export default ConfigMigrationAdapter;
