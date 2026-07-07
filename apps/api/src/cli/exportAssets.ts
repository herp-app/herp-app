import { bootstrapSystem } from "../bootstrap.js";
import AssetService from "../system/assets/AssetService.js";
import { consoleLog, consoleError } from "../system/utils/helper.js";

/**
 * Disaster-recovery / handover export: materialize every Asset into a normal
 * folder tree (`<target>/<assetTypeName>/<filename>`), readable without herp.
 * Boots the full system layer via {@link bootstrapSystem} (no HTTP server /
 * cron). Works against the live DB or a restored dump; for total DB loss use
 * the manifest.json next to the blob store instead.
 *
 *   pnpm --filter api export-assets -- --target=/path/to/folder
 *   pnpm --filter api export-assets -- --target=./export --manifest
 */
interface ExportArgs {
    target?: string;
    manifest: boolean;
}

function parseArgs(argv: string[]): ExportArgs {
    const args: ExportArgs = { manifest: false };
    for (const arg of argv) {
        if (arg.startsWith("--target=")) {
            args.target = arg.slice("--target=".length);
        } else if (arg === "--manifest") {
            args.manifest = true;
        }
    }
    return args;
}

async function main(): Promise<void> {
    const args = parseArgs(process.argv.slice(2));
    if (!args.target && !args.manifest) {
        consoleError("Usage: export-assets --target=<folder> [--manifest]");
        process.exit(2);
    }

    await bootstrapSystem();

    if (args.manifest) {
        const manifestPath = await AssetService.getInstance().writeManifest();
        consoleLog(`Manifest written to ${manifestPath}`);
    }

    if (args.target) {
        const result = await AssetService.getInstance().exportAssets(args.target);
        consoleLog(`Exported ${result.exported} assets to ${args.target}${result.missing ? ` (${result.missing} blobs missing!)` : ""}`);
    }

    process.exit(0);
}

main().catch((error) => {
    consoleError("export-assets failed", error);
    process.exit(1);
});
