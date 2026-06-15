import type { SearchEngine } from "./SearchEngine.js";
import InMemorySearchAdapter from "../../adapters/search/InMemorySearchAdapter.js";
import MeilisearchAdapter from "../../adapters/search/MeilisearchAdapter.js";
import { getSearchConfig } from "../../serverconfig/index.js";
import { consoleLog } from "../utils/helper.js";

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

/** Override the engine (tests). */
export function setSearchEngine(override: SearchEngine | undefined): void {
    engine = override;
}
