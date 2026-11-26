import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { IValues, IView } from "herp-types";
import { QueryClientProvider } from "@tanstack/react-query";
import Axios, { AxiosError } from "axios";
import { Query } from "mingo";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import { DataContextProvider } from "../../../../../app/dataContext/DataContext";
import useDataContextResolver from "../../../../../app/dataContext/useDataContextResolver";
import { PlannerSidebar } from "./PlannerSidebar";

/**
 * @file Tests of the planner editor of the view designer with the real form and the normal
 * reference widget (E23 D2, D3). The answers of the api are faked with an axios adapter, the field
 * lists are filtered with mingo like the api does. It checks that the pickers offer only the right
 * fields of the right entity (the rank no unique field), that a saved display and a saved day field show and stay, that a
 * change goes up as the new planner, that a new view entity starts a new form, and that the form
 * values stay in the editor's own context.
 */

vi.mock("../../../../../components/translation/Translation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../../../../components/translation/Translation")>()),
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const BUNDLE = "Bundle.6b053bbc813db82617deab71";
const ENTITY_HID = "Entity.6b053bb75b0ea4786938e0cb";
const LIMIT_ENTITY_HID = "Entity.6b053bb8c5a337c75a5198ce";
const DISPLAY_HID = "Display.6b053bbb0d071572f2e73dbf";
const OTHER_DISPLAY_HID = "Display.6b053bbcf781f1d6fef2ff3a";

function fieldOf(hid: string, name: string, label: string, fieldType: string, optional?: boolean, unique?: boolean) {
    return {
        _hid: hid, type: "field", bundle: BUNDLE, name, label, fieldType,
        ...(optional ? { optional: true } : {}),
        ...(unique ? { unique: true } : {}),
    };
}

const DUE = fieldOf("Field__dateOnly.6b053bb8a03910c78aef1fc6", "due", "Due", "dateOnly", true);
/** A required date field: a planner can not use it, its backlog would show every record. */
const START = fieldOf("Field__date.6b053bbcd9e7febfe5340f1f", "start", "Start", "date");
const RANK = fieldOf("Field__number.6b053bba0ff153280b0be4bc", "rank", "Rank", "number");
const POINTS = fieldOf("Field__number.6b053bbbda5bf7639b004190", "points", "Points", "number", true);
/** A unique number field like a kanban weight: a renumber of the planner would fail on it. */
const WEIGHT = fieldOf("Field__number.6b056471861ad7c4ae949751", "weight", "Weight", "number", true, true);
const TITLE = fieldOf("Field__string.6b053bbc3ff10075c9496baf", "title", "Title", "string");
const LIMIT_DAY = fieldOf("Field__date.6b053bbbbafa19a53451e1e9", "day", "Day", "date");
const LIMIT_VALUE = fieldOf("Field__number.6b053bbc29d636e66c97c432", "capacity", "Capacity points", "number");
const ALL_FIELDS = [DUE, START, RANK, POINTS, WEIGHT, TITLE, LIMIT_DAY, LIMIT_VALUE];

const ENTITY = {
    _hid: ENTITY_HID, type: "entity", bundle: BUNDLE, name: "job", label: "Job",
    fields: { due: DUE, start: START, rank: RANK, points: POINTS, weight: WEIGHT, title: TITLE },
};
const LIMIT_ENTITY = {
    _hid: LIMIT_ENTITY_HID, type: "entity", bundle: BUNDLE, name: "capacityDay", label: "Capacity day",
    fields: { day: LIMIT_DAY, capacity: LIMIT_VALUE },
};
const ENTITIES: Record<string, unknown> = { [ENTITY_HID]: ENTITY, [LIMIT_ENTITY_HID]: LIMIT_ENTITY };

/** The displays as the api stores them: the entity is a hid. */
const DISPLAYS = [
    { _hid: DISPLAY_HID, type: "display", bundle: BUNDLE, name: "jobCard", label: "Job card", entity: ENTITY_HID },
    { _hid: OTHER_DISPLAY_HID, type: "display", bundle: BUNDLE, name: "dayCard", label: "Day card", entity: LIMIT_ENTITY_HID },
];

/** One display as the api sends it by its hid: the entity is loaded. */
function loadedDisplay(hid: string) {
    const display = DISPLAYS.find((item) => item._hid === hid);
    return display ? { ...display, entity: ENTITIES[display.entity] } : undefined;
}

interface ListRequest {
    path: string;
    filter: { fields?: Record<string, unknown> };
}

const PLANNER = {
    dateField: DUE._hid,
    rankField: RANK._hid,
    cardDisplay: DISPLAY_HID,
    capacities: [
        { key: "people", label: "People", sumField: POINTS._hid, limit: { value: 420 } },
        {
            key: "machine",
            label: "Machine",
            sumField: POINTS._hid,
            limit: { fromEntity: { entity: LIMIT_ENTITY_HID, dateField: LIMIT_DAY._hid, valueField: LIMIT_VALUE._hid } },
        },
    ],
    settings: { disableFilter: true },
};

function viewOf(planner: Record<string, unknown> | null): IView {
    return {
        _hid: "View.6b053bbda4eb032c0a7fced0",
        type: "view",
        bundle: BUNDLE,
        name: "jobs",
        label: "Jobs",
        entity: ENTITY,
        // The hid of the view type block must stay when the planner changes.
        viewType: planner ? { _hid: "", planner } : {},
    } as unknown as IView;
}

/** The text input of the field at a form path. */
function inputAt(path: string): HTMLInputElement {
    const input = document.querySelector<HTMLInputElement>(`[data-field-path='${path}'] input:not([aria-hidden])`);
    if (!input) throw new Error(`No input at ${path}`);
    return input;
}

/** Opens the picker at a form path and gives the texts of its options once they are there. */
async function optionsAt(path: string, waitFor: string): Promise<string[]> {
    fireEvent.keyDown(inputAt(path), { key: "ArrowDown" });
    const listbox = await screen.findByRole("listbox");
    await within(listbox).findByText(waitFor);
    // The picked option carries a check icon. Its ligature text is no part of the label.
    return within(listbox).getAllByRole("option").map((option) => Array.from(option.childNodes)
        .filter((node) => !(node instanceof Element && node.getAttribute("aria-hidden") === "true"))
        .map((node) => node.textContent ?? "")
        .join(""));
}

describe("PlannerSidebar", () => {
    const originalAdapter = Axios.defaults.adapter;
    let lists: ListRequest[];

    beforeEach(() => {
        lists = [];
        const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
            const url = decodeURIComponent(String(config.url).replace(/^.*?(\/(entities|fields|displays|forms|bundles)\b)/, "$1"));
            const ok = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
            const [path, query = ""] = url.split("?");
            const filterParam = /(?:^|&)filter=(.*?)(&|$)/.exec(query)?.[1];
            const filter: ListRequest["filter"] = filterParam ? JSON.parse(filterParam) : {};
            const byId = /^\/(entities|displays|fields)\/(.+)$/.exec(path);
            if (byId?.[1] === "entities" && ENTITIES[byId[2]]) return ok(ENTITIES[byId[2]]);
            // A saved field hid is loaded by its id through the endpoint of its family.
            const fieldById = byId?.[1] === "fields" ? ALL_FIELDS.find((item) => item._hid === byId[2]) : undefined;
            if (fieldById) return ok(fieldById);
            if (byId?.[1] === "displays" && loadedDisplay(byId[2])) return ok(loadedDisplay(byId[2]));
            const listed: Record<string, unknown[]> = { "/fields": ALL_FIELDS, "/displays": DISPLAYS, "/forms": [], "/entities": Object.values(ENTITIES), "/bundles": [] };
            if (listed[path]) {
                lists.push({ path, filter });
                const matching = new Query(filter.fields ?? {}).find(listed[path] as Array<Record<string, unknown>>).all();
                return ok({ data: matching, length: matching.length });
            }
            throw new AxiosError("Not found", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                status: 404, statusText: "Not found", data: {}, headers: {}, config,
            });
        };
        Axios.defaults.adapter = adapter;
    });

    afterEach(async () => {
        cleanup();
        await queryClient.cancelQueries();
        queryClient.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function renderSidebar(planner: Record<string, unknown> | null = PLANNER) {
        const onViewTypeChange = vi.fn();
        const view = viewOf(planner);
        render(<QueryClientProvider client={queryClient}>
            <PlannerSidebar view={view} onViewTypeChange={onViewTypeChange} />
        </QueryClientProvider>);
        return { onViewTypeChange, view };
    }

    it("keeps its form values in its own data context, so the preview next to it does not see them", async () => {
        const seen: unknown[] = [];
        function OuterProbe() {
            const { resolved } = useDataContextResolver({ _hid: "", entity: "{{context(formValues:/entity;defaultValue:none)}}" } as unknown as IValues);
            seen.push((resolved as Record<string, unknown> | undefined)?.entity);
            return null;
        }
        render(<QueryClientProvider client={queryClient}>
            <DataContextProvider contextName="designer">
                <PlannerSidebar view={viewOf(PLANNER)} onViewTypeChange={vi.fn()} />
                <OuterProbe />
            </DataContextProvider>
        </QueryClientProvider>);

        await waitFor(() => expect(inputAt("capacities.0.label").value).toBe("People"));
        expect(seen.length).toBeGreaterThan(0);
        expect(seen.filter((entity) => entity === ENTITY_HID)).toEqual([]);
    });

    it("shows nothing for a view without a planner", () => {
        renderSidebar(null);

        expect(document.querySelector("[data-field-path]")).toBeNull();
    });

    it("shows the stored values", async () => {
        renderSidebar();

        await waitFor(() => expect(inputAt("capacities.0.label").value).toBe("People"));
        expect(inputAt("capacities.1.key").value).toBe("machine");
        expect(inputAt("capacities.0.limit.value").value).toBe("420");
    });

    it("sends a changed capacity up as the new planner and keeps the rest of the view type", async () => {
        const { onViewTypeChange } = renderSidebar();
        await waitFor(() => expect(inputAt("capacities.0.label").value).toBe("People"));

        fireEvent.change(inputAt("capacities.0.label"), { target: { value: "Team" } });

        await waitFor(() => expect(onViewTypeChange).toHaveBeenCalled());
        // Every key of every capacity is sent, an empty one as null, because the api pairs capacities by index.
        const machine = PLANNER.capacities[1] as { limit: { fromEntity: Record<string, unknown> } };
        expect(onViewTypeChange).toHaveBeenLastCalledWith({
            _hid: "",
            planner: {
                ...PLANNER,
                capacities: [
                    { ...PLANNER.capacities[0], label: "Team" },
                    { ...machine, limit: { fromEntity: { ...machine.limit.fromEntity, filter: null } } },
                ],
            },
        });
    });

    it("sends nothing when the values come back to the stored ones", async () => {
        const { onViewTypeChange } = renderSidebar();
        await waitFor(() => expect(inputAt("capacities.0.label").value).toBe("People"));

        fireEvent.change(inputAt("capacities.0.label"), { target: { value: "Team" } });
        await waitFor(() => expect(onViewTypeChange).toHaveBeenCalledTimes(1));
        fireEvent.change(inputAt("capacities.0.label"), { target: { value: "People" } });
        await new Promise((resolve) => setTimeout(resolve, 100));

        expect(onViewTypeChange).toHaveBeenCalledTimes(1);
    });

    it("offers the date fields of a newly picked limit entity", async () => {
        const { onViewTypeChange } = renderSidebar();
        await waitFor(() => expect(inputAt("capacities.1.limit.fromEntity.entity").value).toBe("Capacity day"));

        fireEvent.keyDown(inputAt("capacities.1.limit.fromEntity.entity"), { key: "ArrowDown" });
        const listbox = await screen.findByRole("listbox");
        fireEvent.click(await within(listbox).findByText("Job"));
        await waitFor(() => expect(onViewTypeChange).toHaveBeenCalled());
        await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());

        expect(await optionsAt("capacities.1.limit.fromEntity.dateField", "Due")).toEqual(["Due", "Start"]);
    });

    it("offers only the optional date fields of the view entity for the day", async () => {
        renderSidebar();

        expect(await optionsAt("dateField", "Due")).toEqual(["Due"]);
        const fieldLists = lists.filter((request) => request.path === "/fields");
        expect(fieldLists.length).toBeGreaterThan(0);
        for (const request of fieldLists) {
            expect(JSON.stringify(request.filter)).not.toContain("Could not resolve");
        }
    });

    it("offers only the number fields without unique of the view entity for the rank", async () => {
        renderSidebar({ ...PLANNER, rankField: undefined });

        expect(await optionsAt("rankField", "Rank")).toEqual(["Rank", "Points"]);
    });

    it("filters the pickers by the new view entity after the entity changed", async () => {
        const onViewTypeChange = vi.fn();
        const planner = { ...PLANNER, rankField: undefined };
        const { rerender } = render(<QueryClientProvider client={queryClient}>
            <PlannerSidebar view={viewOf(planner)} onViewTypeChange={onViewTypeChange} />
        </QueryClientProvider>);
        expect(await optionsAt("rankField", "Rank")).toEqual(["Rank", "Points"]);
        fireEvent.keyDown(inputAt("rankField"), { key: "Escape" });
        await waitFor(() => expect(screen.queryByRole("listbox")).toBeNull());

        rerender(<QueryClientProvider client={queryClient}>
            <PlannerSidebar view={{ ...viewOf(planner), entity: LIMIT_ENTITY } as unknown as IView} onViewTypeChange={onViewTypeChange} />
        </QueryClientProvider>);
        // An edit publishes the live form values. They must hold the new entity, not the old one.
        await waitFor(() => expect(inputAt("capacities.0.label").value).toBe("People"));
        fireEvent.change(inputAt("capacities.0.label"), { target: { value: "Team" } });
        await waitFor(() => expect(onViewTypeChange).toHaveBeenCalled());

        expect(await optionsAt("rankField", "Capacity points")).toEqual(["Capacity points"]);
    });

    it("offers only the date fields of the limit entity for the day of a limit", async () => {
        renderSidebar();

        expect(await optionsAt("capacities.1.limit.fromEntity.dateField", "Day")).toEqual(["Day"]);
    });

    it("offers only the displays of the view entity for the card", async () => {
        renderSidebar({ ...PLANNER, cardDisplay: undefined });

        expect(await optionsAt("cardDisplay", "Job card")).toEqual(["Job card"]);
    });

    it("keeps a saved card display, the display loads with its entity as an object", async () => {
        const { onViewTypeChange } = renderSidebar();

        await waitFor(() => expect(inputAt("cardDisplay").value).toBe("Job card"));
        // The widget would clear a value that fails its filter after 100 ms.
        await new Promise((resolve) => setTimeout(resolve, 300));
        expect(inputAt("cardDisplay").value).toBe("Job card");
        expect(onViewTypeChange).not.toHaveBeenCalled();
    });

    it("shows a saved day field without opening its picker", async () => {
        const { onViewTypeChange } = renderSidebar();

        await waitFor(() => expect(inputAt("dateField").value).toBe("Due"));
        await waitFor(() => expect(inputAt("capacities.1.limit.fromEntity.dateField").value).toBe("Day"));
        expect(onViewTypeChange).not.toHaveBeenCalled();
    });
});
