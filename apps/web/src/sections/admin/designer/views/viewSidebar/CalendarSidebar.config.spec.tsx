import type { FieldPath, IView } from "herp-types";
import type { ReactElement } from "react";
import { contentId, contentValues, currentUser, formValues, hostContext, referencedContent } from "herp-context";
import { QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "../../../../../../test/util/test-utils";
import { queryClient } from "../../../../../utils/queryClient";
import { useAvailableContracts } from "../../../../../app/dataContext/ConfigContext";
import { useMergedDataContext } from "../../../../../app/dataContext/DataContext";
import { CalendarSidebar } from "./CalendarSidebar";

/**
 * @file Tests that the calendar editor tells the pill picker which context keys exist at runtime.
 * The background filter offers the keys a calendar has (like the planner), the title offers only
 * the record (`referencedContent`), like the default reference label of an entity. The editor
 * publishes the fields of the view entity under that key. The form is replaced by a probe that
 * reads the keys where a field would read them, through the field wrapper of the form.
 */

type Wrapper = (props: { children: ReactElement; path: FieldPath }) => ReactElement;

const seen: Record<string, string[] | undefined> = {};
const published: { referencedContent?: string[] } = {};

function KeysProbe({ name }: { name: string }) {
    const available = useAvailableContracts();
    seen[name] = available ? Array.from(available.keys).filter((key) => !available.exclude.some((re) => re.test(key))).sort() : undefined;
    const { data } = useMergedDataContext();
    const schema = data?.referencedContent?.schema;
    if (schema) published.referencedContent = Object.keys(schema).sort();
    return null;
}

vi.mock("../../../../../components/forms/Form", () => ({
    default: function FormProbe({ fieldWrapper }: { fieldWrapper?: Wrapper }) {
        const wrap: Wrapper = fieldWrapper ?? (({ children }) => children);
        return <>
            {wrap({ children: <KeysProbe name="title" />, path: ["title"] })}
            {wrap({ children: <KeysProbe name="background.filter" />, path: ["background", "filter"] })}
        </>;
    },
}));

const VIEW = {
    _hid: "View.6b083d53ef62e7fef1e1a1e4",
    type: "view",
    name: "appointments",
    entity: {
        _hid: "Entity.6b083d53c4e42ce16f84af2b",
        type: "entity",
        name: "appointment",
        fields: {
            title: { _hid: "Field__string.6b083d5422e5c6fcc8f74e9e", type: "field", name: "title", label: "Title", fieldType: "string" },
            when: { _hid: "Field__dateRange.6b083d54bf6e57c30c6fcd8a", type: "field", name: "when", label: "When", fieldType: "dateRange" },
        },
    },
    viewType: { calendar: { settings: {} } },
} as unknown as IView;

describe("CalendarSidebar: the context keys of the pill picker", () => {
    afterEach(() => {
        cleanup();
        for (const key of Object.keys(seen)) delete seen[key];
        delete published.referencedContent;
    });

    it("offers the runtime keys of a calendar to the background filter", () => {
        render(<QueryClientProvider client={queryClient}><CalendarSidebar view={VIEW} onViewTypeChange={vi.fn()} /></QueryClientProvider>);

        const expected = [contentId, contentValues, formValues, currentUser, hostContext].map((contract) => contract.key).sort();
        expect(seen["background.filter"]).toEqual(expected);
    });

    it("offers only the record to the title", () => {
        render(<QueryClientProvider client={queryClient}><CalendarSidebar view={VIEW} onViewTypeChange={vi.fn()} /></QueryClientProvider>);

        expect(seen.title).toEqual([referencedContent.key]);
    });

    it("publishes the fields of the view entity as the record", async () => {
        render(<QueryClientProvider client={queryClient}><CalendarSidebar view={VIEW} onViewTypeChange={vi.fn()} /></QueryClientProvider>);

        await waitFor(() => expect(published.referencedContent).toEqual(["title", "when"]));
    });
});
