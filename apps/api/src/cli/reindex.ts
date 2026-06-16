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
 */
interface ReindexArgs {
    all: boolean;
    type?: string;
    hid?: string;
}

function parseArgs(argv: string[]): ReindexArgs {
    const args: ReindexArgs = { all: false };
    for (const arg of argv) {
        if (arg === "--all") {
            args.all = true;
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
        consoleError("Usage: reindex --all | --type=<bundle>/<entity> | --hid=<contentHid>");
        process.exit(2);
    }

    await bootstrapSystem();
    const service = ReindexService.getInstance();

    if (args.hid) {
        await service.reindexOne(args.hid);
        consoleLog(`Done: reindexed ${args.hid}`);
    } else if (args.type) {
        const [bundle, entity] = args.type.split("/");
        if (!bundle || !entity) {
            consoleError("--type must be in the form <bundle>/<entity>");
            process.exit(2);
        }
        const count = await service.reindexType(bundle, entity);
        consoleLog(`Done: ${count} ${bundle}__${entity} documents`);
    } else {
        const results = await service.reindexAll();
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
