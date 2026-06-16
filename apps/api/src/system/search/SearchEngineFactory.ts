import type { SearchEngine } from "./SearchEngine.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import MeilisearchAdapter from "../../adapters/search/MeilisearchAdapter.js";
import { getSearchConfig } from "../../serverconfig/index.js";
import { consoleLog, consoleError } from "../utils/helper.js";

let engine: SearchEngine | undefined;

/**
 * Returns the process-wide {@link SearchEngine}. Chooses {@link MeilisearchAdapter}
 * when a search host is configured (`search.host` / `search__host`), otherwise the
 * {@link InMemorySearchAdapter} fallback so local dev works without Meilisearch.
 */
export function getSearchEngine(): SearchEngine {
    if (!engine) {
        const config = getSearchConfig();
        if (config.host) {
            consoleLog(`Search: using Meilisearch at ${config.host}`);
            engine = new MeilisearchAdapter({ host: config.host, apiKey: config.apiKey });
        } else {
            consoleLog("Search: no host configured, using in-memory fallback engine");
            engine = new InMemorySearchAdapter();
        }
    }
    return engine;
}

/**
 * Eagerly resolves the engine and probes reachability at startup, so a
 * misconfigured/unreachable Meilisearch surfaces immediately. Non-fatal: the
 * app still boots (search just stays unavailable until the engine is reachable).
 */
export async function initSearchEngine(): Promise<void> {
    const e = getSearchEngine();
    const reachable = await e.health().catch(() => false);
    if (reachable) {
        consoleLog("Search: engine reachable");
    } else {
        consoleError("Search: engine NOT reachable — search will be unavailable until it is");
    }
}

/** Override the engine (tests). */
export function setSearchEngine(override: SearchEngine | undefined): void {
    engine = override;
}
