import { bootstrapSystem } from "../bootstrap.js";
import ReindexService from "../system/search/ReindexService.js";
import { consoleLog, consoleError } from "../system/utils/helper.js";

/**
 * In-process search reindex command. Boots the full system layer via
 * {@link bootstrapSystem} (no HTTP server / cron) and rebuilds the search index
 * through {@link ReindexService}.
 *
 *   pnpm --filter api reindex -- --all
 *   pnpm --filter api reindex -- --type=<bundle>/<entity>
 *   pnpm --filter api reindex -- --hid=<contentHid>
 *
 * Add `--repair` to also remove stale index entries (drift repair): entries the
 * index holds but the source of truth no longer has. Combines with `--all` or
 * `--type` (not with `--hid`, which only ever adds one document).
 *
 *   pnpm --filter api reindex -- --repair --all
 *   pnpm --filter api reindex -- --repair --type=<bundle>/<entity>
 */
interface ReindexArgs {
    all: boolean;
    type?: string;
    hid?: string;
    repair: boolean;
}

function parseArgs(argv: string[]): ReindexArgs {
    const args: ReindexArgs = { all: false, repair: false };
    for (const arg of argv) {
        if (arg === "--all") {
            args.all = true;
        } else if (arg === "--repair") {
            args.repair = true;
        } else if (arg.startsWith("--type=")) {
            args.type = arg.slice("--type=".length);
        } else if (arg.startsWith("--hid=")) {
            args.hid = arg.slice("--hid=".length);
        }
    }
    return args;
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    if (!args.all && !args.type && !args.hid) {
        consoleError("Usage: reindex [--repair] --all | --type=<bundle>/<entity> | --hid=<contentHid>");
        process.exit(2);
    }
    if (args.repair && args.hid) {
        consoleError("--repair cannot be combined with --hid (use --all or --type)");
        process.exit(2);
    }

    await bootstrapSystem();
    const app = ReindexService.getInstance();

    if (args.repair && args.type) {
        const [bundle, entity] = args.type.split("/");
        if (!bundle || !entity) {
            consoleError("--type must be in the form <bundle>/<entity>");
            process.exit(2);
        }
        const result = await app.repairType(bundle, entity);
        consoleLog(`Done: ${result.type} — ${result.indexed} indexed, ${result.removed} stale removed`);
    } else if (args.repair) {
        const results = await app.repairAll();
        const indexed = results.reduce((sum, r) => sum + r.indexed, 0);
        const removed = results.reduce((sum, r) => sum + r.removed, 0);
        consoleLog(`Done: ${results.length} type(s), ${indexed} indexed, ${removed} stale removed`);
        for (const r of results) {
            consoleLog(`  ${r.type}: ${r.indexed} indexed, ${r.removed} removed`);
        }
    } else if (args.hid) {
        await app.reindexOne(args.hid);
        consoleLog(`Done: reindexed ${args.hid}`);
    } else if (args.type) {
        const [bundle, entity] = args.type.split("/");
        if (!bundle || !entity) {
            consoleError("--type must be in the form <bundle>/<entity>");
            process.exit(2);
        }
        const count = await app.reindexType(bundle, entity);
        consoleLog(`Done: ${count} ${bundle}__${entity} documents`);
    } else {
        const results = await app.reindexAll();
        const total = results.reduce((sum, r) => sum + r.count, 0);
        consoleLog(`Done: ${results.length} type(s), ${total} documents`);
        for (const r of results) {
            consoleLog(`  ${r.type}: ${r.count}`);
        }
    }

    process.exit(0);
}

main().catch((error) => {
    consoleError("Reindex failed:", error?.message ?? error, error?.stack);
    process.exit(1);
});
