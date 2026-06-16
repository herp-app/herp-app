import axios from "axios";
import type { IValues } from "herp-types";
import { Config } from "../../../Config";
import { getLabel } from "../../../utils/helper";
import { registerPaletteSource } from "../registry";
import type { PaletteItem, PaletteSource } from "../types";

const RECORD_LIMIT = 50;

interface SearchHit {
    _hid: string;
    _type: string;
}

/**
 * Records source: runs `POST /content/search` (text only; filters/sort stay on
 * Mongo), then hydrates each hit through the masked content endpoint for a label
 * and optional per-type result display.
 */
export const recordsSource: PaletteSource = {
    id: "records",
    priority: 20,
    async search(query, ctx) {
        if (!query.trim()) {
            return [];
        }
        let hits: SearchHit[] = [];
        let displays: Record<string, string> = {};
        try {
            const res = await axios.post<{ hits: SearchHit[]; displays?: Record<string, string> }>(
                `${Config.backend_uri}/content/search`,
                { q: query, limit: RECORD_LIMIT },
            );
            hits = res.data?.hits ?? [];
            displays = res.data?.displays ?? {};
        } catch (e) {
            // eslint-disable-next-line no-console
            console.error("[palette] /content/search failed", e);
            throw e;
        }

        return Promise.all(hits.map(async (hit): Promise<PaletteItem> => {
            const [bundle, entity] = hit._type.split("__");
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
                type: entity,
                displayId: displays[hit._type],
                values,
                execute: () => { void ctx.goToContent(hit._hid); },
            };
        }));
    },
};

registerPaletteSource(recordsSource);
