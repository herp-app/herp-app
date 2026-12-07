import * as Fs from 'fs';
import { bootstrapSystem } from '../bootstrap.js';
import ConfigurationDAO from '../system/configurations/ConfigurationDAO.js';
import { bundleMigrationOutput } from './bundleMigrationOutput.js';
import { consoleLog, consoleError } from '../system/utils/helper.js';

/**
 * @file The export-bundle-migration command. It reads a bundle's config from the configurations
 * folder and writes one merged ensure migration that an app can ship. This is the inverse of the
 * ensure writers. It boots the full system layer via {@link bootstrapSystem} without HTTP or cron.
 * So it needs a running Mongo and a real configurations tree. Use it to move config from dev to
 * live, or to export a bundle as an app.
 *
 * A document of the bundle may name a feature the export does not hold: the yml of the feature was
 * removed or is marked deleted, or the key names a feature of another bundle. The command then
 * prints one line per such document, writes nothing and exits with 1, because a replay of that
 * migration would stop halfway.
 *
 * The command itself only reads the arguments, loads the configurations and writes. What it writes
 * is built by bundleMigrationOutput.ts, which has a spec.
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

    // A refusal holds no file, so nothing can be written past it.
    const result = bundleMigrationOutput(all, bundleName, args.label);
    if ('problems' in result) {
        for (const problem of result.problems) {
            consoleError(problem);
        }
        process.exit(1);
    }

    if (args.out) {
        await Fs.promises.writeFile(args.out, result.output);
        consoleLog(`Exported ${result.operationCount} operation(s) from bundle "${bundleName}" → ${args.out}`);
    } else {
        process.stdout.write(result.output);
    }

    process.exit(0);
}

main().catch((error) => {
    consoleError('Export failed:', error?.message ?? error, error?.stack);
    process.exit(1);
});
