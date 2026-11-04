import * as Fs from 'fs';
import * as yaml from 'js-yaml';
import { bootstrapSystem } from '../bootstrap.js';
import ConfigurationDAO from '../system/configurations/ConfigurationDAO.js';
import { bundleToEnsureOperations } from '../system/migrations/bundleToEnsureOperations.js';
import { consoleLog, consoleError } from '../system/utils/helper.js';

/**
 * @file The export-bundle-migration command. It reads a bundle's config from the configurations
 * folder and writes one merged ensure migration that an app can ship. This is the inverse of the
 * ensure writers. It boots the full system layer via {@link bootstrapSystem} without HTTP or cron.
 * So it needs a running Mongo and a real configurations tree. Use it to move config from dev to
 * live, or to export a bundle as an app.
 *
 *   pnpm --filter api export-bundle-migration -- --bundle=<name> [--label=<label>] [--out=<path>]
 */

interface ExportBundleMigrationArgs {
    bundle?: string;
    out?: string;
    label?: string;
}

function parseArgs(argv: Array<string>): ExportBundleMigrationArgs {
    const args: ExportBundleMigrationArgs = {};
    for (const arg of argv) {
        if (arg.startsWith('--bundle=')) {
            args.bundle = arg.slice('--bundle='.length);
        } else if (arg.startsWith('--out=')) {
            args.out = arg.slice('--out='.length);
        } else if (arg.startsWith('--label=')) {
            args.label = arg.slice('--label='.length);
        }
    }
    return args;
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    if (!args.bundle) {
        consoleError('Usage: export-bundle-migration --bundle=<name> [--label=<label>] [--out=<path>]');
        process.exit(2);
    }
    const bundleName = args.bundle;

    await bootstrapSystem();

    const all = await ConfigurationDAO.getInstance().getAll();
    const bundleConfig = all.find((config) => config.type === 'bundle' && config.name === bundleName);
    if (!bundleConfig) {
        consoleError(`Bundle "${bundleName}" not found in the configurations folder`);
        process.exit(1);
    }
    const bundleHid = String(bundleConfig._hid);
    const configObjects = [bundleConfig, ...all.filter((config) => String(config.bundle) === bundleHid)];

    const operations = bundleToEnsureOperations(configObjects, bundleName, bundleHid);
    const output = yaml.dump({
        bundle: bundleName,
        label: args.label ?? `Capture of ${bundleName}`,
        operations,
    });

    if (args.out) {
        await Fs.promises.writeFile(args.out, output);
        consoleLog(`Captured ${operations.length} operation(s) from bundle "${bundleName}" → ${args.out}`);
    } else {
        process.stdout.write(output);
    }

    process.exit(0);
}

main().catch((error) => {
    consoleError('Capture failed:', error?.message ?? error, error?.stack);
    process.exit(1);
});
