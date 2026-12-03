import axios from "axios";
import type { IValues } from "herp-types";
import { Config } from "../../../Config";
import { getLabel } from "../../../utils/helper";
import { registerPaletteSource } from "../registry";
import { splitTypeKey, toSearchType } from "../typeChips";
import type { PaletteItem, PaletteSearchResult, PaletteSource } from "../types";

/** Most records shown at once. */
const RECORD_LIMIT = 50;
/** Hits per content type in the cross-type mix. */
const PER_TYPE = 8;

interface SearchHit {
    _hid: string;
    _type: string;
}

interface SearchResponse {
    hits: SearchHit[];
    displays?: Record<string, string>;
    totals?: Record<string, number>;
}

/**
 * @file Records source (weight 300, below navigation and app entries): runs `POST /content/search` (text only; filters/sort stay on
 * Mongo), then hydrates each hit through the masked content endpoint for a label
 * and optional per-type result display.
 *
 * Without a type filter the search runs per type (`perType`): every type gets
 * its share of the page and the response carries a total per type, which the
 * palette turns into its type chips. With exactly one type selected the full
 * ranked page of that type is fetched; several selected types are searched per
 * type again, restricted to the selection.
 */
export const recordsSource: PaletteSource = {
    id: "records",
    weight: 300,
    async search(query, ctx): Promise<PaletteSearchResult> {
        if (!query.trim()) {
            return { items: [] };
        }
        const types = (ctx.types ?? []).map(toSearchType).filter((type): type is string => type !== undefined);
        // One selected type gets its full ranked page; several selected types
        // (or none) share the page per type so no single one crowds out the rest.
        const body = types.length === 1
            ? { q: query, types, limit: RECORD_LIMIT }
            : { q: query, ...(types.length > 1 ? { types } : {}), limit: RECORD_LIMIT, perType: PER_TYPE };
        let hits: SearchHit[] = [];
        let displays: Record<string, string> = {};
        let typeCounts: Record<string, number> | undefined;
        try {
            const res = await axios.post<SearchResponse>(`${Config.backend_uri}/content/search`, body);
            hits = res.data?.hits ?? [];
            displays = res.data?.displays ?? {};
            typeCounts = types.length > 0 ? undefined : res.data?.totals;
        } catch (e) {
            // eslint-disable-next-line no-console
            console.error("[palette] /content/search failed", e);
            throw e;
        }

        const items = await Promise.all(hits.map(async (hit): Promise<PaletteItem> => {
            const { bundle, entity } = splitTypeKey(hit._type) ?? { bundle: "", entity: hit._type };
            let label = hit._hid;
            let values: IValues | undefined;
            try {
                values = await ctx.queryClient.fetchQuery<IValues>({
                    queryKey: [`/content/${bundle}/${entity}/${hit._hid}`],
                    staleTime: 60_000,
                });
                label = getLabel(values) || hit._hid;
            } catch {
                // hidden/deleted between index and read — fall back to the hid
            }
            return {
                id: hit._hid,
                label,
                sublabel: entity,
                group: "Records",
                type: hit._type,
                displayId: displays[hit._type],
                values,
                execute: () => { void ctx.goToContent(hit._hid); },
            };
        }));
        return typeCounts ? { items, typeCounts } : { items };
    },
};

registerPaletteSource(recordsSource);
