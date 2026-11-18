import type { DraftFieldMigration } from "./fieldMigration/types";
import Axios from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";
import Config from "../../../../../Config";
import { queryClient } from "../../../../../utils/queryClient";
import { withoutEmptyEntityCreates } from "./DesignerSave";

/**
 * @file Spec of the save gate that drops the "a new required field needs a value" question for an
 * entity that holds no records yet. The entity keeps its bundle as a hid, so the gate looks the
 * bundle name up before it counts the records. Whenever it cannot tell, it keeps the question.
 */

const BUNDLE_HID = "Bundle.6179165c20b32aa362bfba11";
const UNKNOWN_BUNDLE_HID = "Bundle.6179165c20b32aa362bfba19";
const BUNDLE = { _hid: BUNDLE_HID, type: "bundle", name: "ordermanagement", label: "Order management" };
const OTHER_BUNDLE = { _hid: "Bundle.6179165c20b32aa362bfba12", type: "bundle", name: "crm", label: "CRM" };
const CONTENT_URL = `${Config.backend_uri}/content/ordermanagement/inquiry?limit=1`;

const NEW_FIELD: DraftFieldMigration = { _fieldHid: "Field__string.6af000000000000000000401", entity: "inquiry", kind: "setDefault", field: "note", isNewField: true };
const CHANGED_FIELD: DraftFieldMigration = { _fieldHid: "Field__string.6af000000000000000000402", entity: "inquiry", kind: "setDefault", field: "title" };
const RENAMED_FIELD: DraftFieldMigration = { _fieldHid: "Field__string.6af000000000000000000403", entity: "inquiry", kind: "rename", field: "subject", from: "subject", to: "topic" };
const DRAFTS = [NEW_FIELD, CHANGED_FIELD, RENAMED_FIELD];

type Answer = { status: number; data?: unknown };

/** Answers the GETs of the gate by URL and records them. */
function serve(answers: Record<string, Answer>) {
    const urls: string[] = [];
    vi.spyOn(Axios, "get").mockImplementation((async (url: string, config?: unknown) => {
        urls.push(url);
        const answer = answers[url] ?? { status: 404 };
        if (answer.status >= 400) {
            throw Object.assign(new Error(`status ${answer.status}`), { response: { status: answer.status }, config });
        }
        return { data: answer.data, status: answer.status, statusText: "", headers: {}, config };
    }) as unknown as typeof Axios.get);
    return urls;
}

/** The bundle as the gate may read it: by its hid or from the list. */
function bundleAnswers(status = 200): Record<string, Answer> {
    return {
        [`${Config.backend_uri}/bundles/${BUNDLE_HID}`]: { status, data: BUNDLE },
        [`${Config.backend_uri}/bundles`]: { status, data: [OTHER_BUNDLE, BUNDLE] },
    };
}

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

describe("withoutEmptyEntityCreates", () => {
    it("drops the question for new fields when the entity holds no records", async () => {
        const urls = serve({ ...bundleAnswers(), [CONTENT_URL]: { status: 200, data: { data: [], length: 0 } } });
        const kept = await withoutEmptyEntityCreates(DRAFTS, { entityName: "inquiry", entityBundle: BUNDLE_HID });
        expect(kept).toEqual([CHANGED_FIELD, RENAMED_FIELD]);
        expect(urls).toContain(CONTENT_URL);
    });

    it("keeps every question when the entity holds records", async () => {
        serve({ ...bundleAnswers(), [CONTENT_URL]: { status: 200, data: { data: [{ _hid: "x" }], length: 3 } } });
        expect(await withoutEmptyEntityCreates(DRAFTS, { entityName: "inquiry", entityBundle: BUNDLE_HID })).toEqual(DRAFTS);
    });

    it("keeps every question and counts nothing when the bundle name is not known", async () => {
        const urls = serve({ ...bundleAnswers(), [CONTENT_URL]: { status: 200, data: { data: [], length: 0 } } });
        expect(await withoutEmptyEntityCreates(DRAFTS, { entityName: "inquiry", entityBundle: UNKNOWN_BUNDLE_HID })).toEqual(DRAFTS);
        expect(urls.filter((url) => url.includes("/content/"))).toEqual([]);
    });

    it("keeps every question and counts nothing when the bundle may not be read", async () => {
        const urls = serve({ ...bundleAnswers(403), [CONTENT_URL]: { status: 200, data: { data: [], length: 0 } } });
        expect(await withoutEmptyEntityCreates(DRAFTS, { entityName: "inquiry", entityBundle: BUNDLE_HID })).toEqual(DRAFTS);
        expect(urls.filter((url) => url.includes("/content/"))).toEqual([]);
    });

    it("asks nothing without a new field, an entity name or a bundle", async () => {
        const urls = serve({});
        expect(await withoutEmptyEntityCreates([CHANGED_FIELD], { entityName: "inquiry", entityBundle: BUNDLE_HID })).toEqual([CHANGED_FIELD]);
        expect(await withoutEmptyEntityCreates(DRAFTS, { entityBundle: BUNDLE_HID })).toEqual(DRAFTS);
        expect(await withoutEmptyEntityCreates(DRAFTS, { entityName: "inquiry" })).toEqual(DRAFTS);
        expect(urls).toEqual([]);
    });
});
