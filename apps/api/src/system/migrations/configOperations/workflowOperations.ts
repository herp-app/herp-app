import * as Path from 'path';
import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import _ from 'lodash';
import type { IMigrationOperationParams, ConfigChangeKind } from 'herp-types';
import { generateNewId } from '../../utils/idProvider/IdProvider.js';
import { consoleLog } from '../../utils/helper.js';
import { pluralizeType } from '../../configurations/ConfigurationDAO.js';
import type { ConfigOperationContext } from './types.js';
import { findBundleHid } from './helpers.js';

// Optional workflow keys: persisted when set, removed from the yml when
// cleared. `label` is handled separately (always written, never removed).
const WORKFLOW_OPTIONAL_KEYS = ['description', 'icon', 'debug', 'disabled', 'concurrency', 'timeout', 'runAs', 'nodes', 'edges'] as const;

function isEmpty(value: unknown): boolean {
    if (value === undefined || value === null || value === '' || value === false) return true;
    return Array.isArray(value) && value.length === 0;
}


// Not the generic configChangeKind: ensureWorkflow deletes cleared keys from
// the yml, so a cleared param (isEmpty) must compare equal to an absent key —
// otherwise every save reports a change and re-creates a no-op migration.
export async function workflowChangeKind(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<ConfigChangeKind> {
    let bundleHid: string;
    try {
        bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, params.bundle);
    } catch {
        return 'create'; // Bundle not found -> neither is the workflow
    }

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'workflow', name: params.name, bundle: bundleHid },
    );
    if (!existing) return 'create';

    const data = existing.data as Record<string, unknown>;
    for (const key of ['label', 'deleted']) {
        if (params[key] !== undefined && !_.isEqual(data[key], params[key])) return 'update';
    }
    for (const key of WORKFLOW_OPTIONAL_KEYS) {
        if (params[key] === undefined) continue;
        if (isEmpty(params[key])) {
            if (data[key] !== undefined) return 'update'; // ensure would delete the key
        } else if (!_.isEqual(data[key], params[key])) {
            return 'update';
        }
    }
    return 'unchanged';
}


export async function ensureWorkflow(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle, label } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const existing = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'workflow', name, bundle: bundleHid },
    );

    if (existing) {
        const data = existing.data as Record<string, unknown>;
        if (label !== undefined) data.label = label;
        for (const key of WORKFLOW_OPTIONAL_KEYS) {
            if (params[key] === undefined) continue;
            if (isEmpty(params[key])) delete data[key];
            else data[key] = params[key];
        }
        if (params.deleted !== undefined) data.deleted = params.deleted;
        await ctx.fileAdapter.writeFile(
            data,
            existing.path,
            existing.filename,
            existing.fileFormat,
            ['name', 'type'],
        );
        consoleLog(`Updated workflow "${name}"`);
        return;
    }

    const hid = (params._hid as string) || generateNewId('Workflow').toString();
    const workflowData: Record<string, unknown> = {
        _hid: hid,
        type: 'workflow',
        bundle: bundleHid,
        name: name as string,
        label: (label || name) as string,
    };
    for (const key of WORKFLOW_OPTIONAL_KEYS) {
        if (!isEmpty(params[key])) workflowData[key] = params[key];
    }

    const dirPath = Path.join(ctx.configurationsPath, bundle as string, pluralizeType('workflow'));
    await Fs.promises.mkdir(dirPath, { recursive: true });

    const filePath = Path.join(dirPath, `${name}.workflow.yml`);
    await Fs.promises.writeFile(filePath, yaml.dump(workflowData));
    consoleLog(`Created workflow "${name}" in bundle "${bundle}"`);
}


export async function removeWorkflow(ctx: ConfigOperationContext, params: IMigrationOperationParams): Promise<void> {
    const { name, bundle } = params;
    const bundleHid = (params.bundleHid as string) ?? await findBundleHid(ctx, bundle);

    const workflowFile = await ctx.fileAdapter.findFile(
        ctx.configurationsPath,
        { type: 'workflow', name, bundle: bundleHid },
    );

    if (!workflowFile) {
        throw new Error(`Workflow "${name}" not found`);
    }

    const data = workflowFile.data as Record<string, unknown>;
    data.deleted = true;
    await ctx.fileAdapter.writeFile(
        data,
        workflowFile.path,
        workflowFile.filename,
        workflowFile.fileFormat,
        ['name', 'type'],
    );
    consoleLog(`Deleted workflow "${name}"`);
}
