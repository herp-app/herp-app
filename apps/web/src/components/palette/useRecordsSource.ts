import { useCallback, useMemo, useRef } from "react";
import axios from "axios";
import { useQueryClient } from "@tanstack/react-query";
import type { IValues } from "herp-types";
import { Config } from "../../Config";
import { getLabel } from "../../utils/helper";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import type { PaletteItem, PaletteSource } from "./types";

const RECORD_LIMIT = 50;

interface SearchHit {
    _hid: string;
    _type: string;
}

/**
 * Palette source backed by the search engine. Runs `POST /content/search`, then
 * hydrates each hit through the normal (permission-masked) content endpoint to
 * get a human label — the search response carries only `_hid`/`_type`.
 */
export default function useRecordsSource(): PaletteSource {
    const queryClient = useQueryClient();
    const { goToContent } = useTabNavigate();
    const goRef = useRef(goToContent);
    goRef.current = goToContent;

    const search = useCallback(async (query: string): Promise<PaletteItem[]> => {
        if (!query.trim()) {
            return [];
        }
        let hits: SearchHit[] = [];
        let displays: Record<string, string> = {};
        try {
            const res = await axios.post<{ hits: SearchHit[]; total?: number; displays?: Record<string, string> }>(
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
                values = await queryClient.fetchQuery<IValues>({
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
                execute: () => { void goRef.current(hit._hid); },
            };
        }));
    }, [queryClient]);

    return useMemo(() => ({ id: "records", search }), [search]);
}
