import type { AxiosAdapter } from "axios";
import type { IFieldMultiple, IFieldsDisplayDefaultConfiguration, IFieldVocabulary, IFieldWidget } from "herp-types";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import * as Colors from "@mui/material/colors";
import Axios, { AxiosError } from "axios";
import { Provider, createStore } from "jotai";
import { queryClient as appQueryClient } from "../../../../utils/queryClient";
import { DataContextProvider } from "../../../../app/dataContext/DataContext";
import FieldDisplay from "../../FieldDisplay";
import { getDisplayWidgetById } from "../index";
import FieldMultipleVocabularyTags from "./FieldMultipleVocabularyTags";

/**
 * @file Unit tests of the vocabularyTagsDisplay widget: a list of vocabulary keys shows as chips
 * with the term labels, a coloured term fills its chip with its colour and readable text, a term
 * without a colour (or with a stored value that is no known colour) keeps the default chip, an
 * unknown key shows as the key, and FieldDisplay picks the widget for a multiple of vocabulary
 * values.
 */

vi.mock("../../../translation/Translation", () => ({
    default: ({ children }: { children: ReactNode }) => <>{children}</>,
    t: (text: string) => text,
    useT: () => (text: string) => text,
}));

const WIDGET_TYPE_HID = "FieldWidgetType.6af5e72bec7c3763eb554cac";
const VOCABULARY_HID = "Content__system__vocabularies.65f000000000000000000001";

const silentLogger = { log: () => undefined, warn: () => undefined, error: () => undefined };

const tagField = {
    _hid: "Field__vocabulary.65f000000000000000000010",
    type: "field",
    fieldType: "vocabulary",
    name: "tag",
    label: "Tag",
    vocabulary: VOCABULARY_HID,
} as unknown as IFieldVocabulary;

const tagsField = {
    _hid: "Field__multiple.65f000000000000000000011",
    type: "field",
    fieldType: "multiple",
    name: "tags",
    label: "Tags",
    items: tagField,
} as unknown as IFieldMultiple;

const widget = {
    _hid: "FieldWidget.65f000000000000000000012",
    type: "fieldWidget",
    name: "tagChips",
    widgetType: WIDGET_TYPE_HID,
    configuration: { displayLabel: "disable", size: "small" },
} as unknown as IFieldWidget;

const display = {} as IFieldsDisplayDefaultConfiguration;

/** The browser's rgb() form of a hex, as jsdom reports a computed colour. */
function rgbOf(hex: string): string {
    const n = parseInt(hex.slice(1), 16);
    return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

describe("FieldMultipleVocabularyTags (display)", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requested: string[];
    let client: QueryClient;

    beforeEach(() => {
        requested = [];
        const adapter: AxiosAdapter = async (config) => {
            const url = String(config.url).replace(/^.*?(\/vocabularies\/)/, "$1");
            requested.push(url);
            if (url === `/vocabularies/${VOCABULARY_HID}`) {
                return {
                    data: {
                        vocabulary: VOCABULARY_HID,
                        terms: {
                            urgent: { label: "Urgent", active: true, color: "#1a237e" },
                            invoice: { label: "Invoice", active: true, color: "yellow" },
                            later: { label: "Later", active: true },
                            old: { label: "Old", active: false, color: "red" },
                            hacked: { label: "Hacked", active: true, color: "#000;}body{display:none" },
                        },
                        abilities: { extend: false, manage: false },
                    },
                    status: 200, statusText: "OK", headers: {}, config,
                };
            }
            throw new AxiosError("Not Found", AxiosError.ERR_BAD_REQUEST, config, undefined, {
                status: 404, statusText: "Not Found", data: { message: "Not found" }, headers: {}, config,
            });
        };
        Axios.defaults.adapter = adapter;
        client = new QueryClient({
            logger: silentLogger,
            defaultOptions: { queries: { queryFn: appQueryClient.getDefaultOptions().queries?.queryFn } },
        });
    });

    afterEach(async () => {
        cleanup();
        await client.cancelQueries();
        client.clear();
        Axios.defaults.adapter = originalAdapter;
    });

    function renderInApp(node: ReactNode) {
        return render(
            <QueryClientProvider client={client}>
                <ThemeProvider theme={createTheme()}>
                    <Provider store={createStore()}>
                        <DataContextProvider contextName="root">{node}</DataContextProvider>
                    </Provider>
                </ThemeProvider>
            </QueryClientProvider>,
        );
    }

    /** The MUI Chip root around a chip label. */
    function chipOf(label: string): HTMLElement {
        const root = screen.getByText(label).closest(".MuiChip-root");
        if (!root) throw new Error(`no chip for ${label}`);
        return root as HTMLElement;
    }

    /** The computed style of a chip: the colours come from emotion classes, not inline styles. */
    function styleOf(label: string): CSSStyleDeclaration {
        return window.getComputedStyle(chipOf(label));
    }

    /** The background MUI gives a chip without a colour of its own. */
    const defaultChipBackground = "rgba(0, 0, 0, 0.08)";

    it("is the component of the API's vocabularyTagsDisplay widget type", () => {
        expect(getDisplayWidgetById(WIDGET_TYPE_HID)).toBe(FieldMultipleVocabularyTags);
    });

    it("shows each term by its label and fills it with the term's colour", async () => {
        renderInApp(<FieldMultipleVocabularyTags value={["urgent", "invoice", "later"]} field={tagsField} widget={widget} display={display} />);

        expect(await screen.findByText("Urgent")).toBeDefined();
        const urgent = styleOf("Urgent");
        expect(urgent.backgroundColor).toBe(rgbOf("#1a237e"));
        expect(urgent.color).toBe(rgbOf("#ffffff"));

        // A MUI colour name resolves to its shade 500, with dark text on the light yellow.
        const invoice = styleOf("Invoice");
        expect(invoice.backgroundColor).toBe(rgbOf(Colors.yellow[500]));
        expect(invoice.color).toBe("rgba(0, 0, 0, 0.87)");

        // No colour: the default chip, in the configured small size.
        expect(styleOf("Later").backgroundColor).toBe(defaultChipBackground);
        expect(chipOf("Later").classList.contains("MuiChip-sizeSmall")).toBe(true);
        expect(requested).toEqual([`/vocabularies/${VOCABULARY_HID}`]);
    });

    it("keeps a retired term's label and shows an unknown key as the key", async () => {
        renderInApp(<FieldMultipleVocabularyTags value={["old", "gone"]} field={tagsField} widget={widget} display={display} />);

        expect(await screen.findByText("Old")).toBeDefined();
        expect(screen.getByText("gone")).toBeDefined();
        expect(styleOf("gone").backgroundColor).toBe(defaultChipBackground);
        expect(styleOf("Old").backgroundColor).toBe(rgbOf(Colors.red[500]));
    });

    it("shows the default chip for a stored colour that is not a known colour", async () => {
        renderInApp(<FieldMultipleVocabularyTags value={["hacked"]} field={tagsField} widget={widget} display={display} />);

        expect(await screen.findByText("Hacked")).toBeDefined();
        expect(styleOf("Hacked").backgroundColor).toBe(defaultChipBackground);
        expect(window.getComputedStyle(document.body).display).not.toBe("none");
    });

    it("reads nothing and shows no chip for an empty list", async () => {
        const { container } = renderInApp(<FieldMultipleVocabularyTags value={[]} field={tagsField} widget={widget} display={display} />);
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(requested).toEqual([]);
        expect(container.querySelector(".MuiChip-root")).toBeNull();
    });

    it("is what FieldDisplay renders for a multiple of vocabulary values with this widget", async () => {
        renderInApp(<FieldDisplay value={["urgent"]} field={tagsField} widget={widget} display={display} />);
        expect(await screen.findByText("Urgent")).toBeDefined();
        expect(styleOf("Urgent").backgroundColor).toBe(rgbOf("#1a237e"));
    });
});
