import type { ISchema, IValues } from "herp-types";
import type { ReactNode } from "react";
import { describe, it, expect, afterEach } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useEffect } from "react";
import { withContextAliases } from "herp-context";
import {
    DataContextProvider,
    useDataContext,
    useDataContextById,
    useDataContextSchemaById,
    useDataContextSet,
    useMergedDataContext,
} from "./DataContext";
import useDataContextResolver from "./useDataContextResolver";

/**
 * @file Spec of the context alias: a scope that publishes `formValues` and no `contentValues` of
 * its own serves its form values as `contentValues` too, so a pill of the record shows the same
 * data in a form and in a display. An inner scope still wins, and the alias is only read, never
 * written into the scope (so it never syncs).
 */

const FORM_SCHEMA = { title: { _hid: "Field__string.6b0530446ace1f78f83d8601", type: "field", name: "title", label: "Title", fieldType: "string" } } as unknown as ISchema;
const RECORD_SCHEMA = { code: { _hid: "Field__string.6b0530446ace1f78f83d8602", type: "field", name: "code", label: "Code", fieldType: "string" } } as unknown as ISchema;
const FORM_VALUES = { _hid: "", title: "From the form" } as unknown as IValues;
const RECORD_VALUES = { _hid: "", title: "From the record", code: "A-1" } as unknown as IValues;

/** Publishes one key into the scope it sits in. */
function Publish({ contextKey, values, schema }: { contextKey: string; values: IValues; schema: ISchema }) {
    const [setContext] = useDataContextSet(contextKey);
    useEffect(() => {
        setContext(values, schema);
    }, [setContext, values, schema]);
    return null;
}

interface Seen {
    merged?: ReturnType<typeof useMergedDataContext>;
    own?: ReturnType<typeof useDataContext>;
    byId?: IValues;
    schemaById?: ISchema;
    resolved?: IValues;
}

/** Writes what the hooks see into `seen`. */
function Probe({ seen }: { seen: Seen }) {
    seen.merged = useMergedDataContext();
    seen.own = useDataContext();
    seen.byId = useDataContextById<IValues>("contentValues");
    seen.schemaById = useDataContextSchemaById("contentValues");
    seen.resolved = useDataContextResolver({ _hid: "", text: "{{context(contentValues:/title;defaultValue:none)}}" } as unknown as IValues).resolved;
    return null;
}

function renderInStore(element: ReactNode) {
    return render(<Provider store={createStore()}>{element}</Provider>);
}

afterEach(() => cleanup());

describe("context alias contentValues -> formValues", () => {
    it("serves the form values as contentValues in a scope that only publishes formValues", () => {
        const seen: Seen = {};
        renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={FORM_VALUES} schema={FORM_SCHEMA} />
                <Probe seen={seen} />
            </DataContextProvider>,
        );

        expect(seen.merged?.data.contentValues).toEqual({ values: FORM_VALUES, schema: FORM_SCHEMA });
        expect(seen.byId).toEqual(FORM_VALUES);
        expect(seen.schemaById).toEqual(FORM_SCHEMA);
        expect((seen.resolved as unknown as { text: string }).text).toBe("From the form");
    });

    it("never writes the alias into the scope itself", () => {
        const seen: Seen = {};
        renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={FORM_VALUES} schema={FORM_SCHEMA} />
                <Probe seen={seen} />
            </DataContextProvider>,
        );

        expect(Object.keys(seen.own?.data ?? {})).toEqual(["formValues"]);
    });

    it("keeps the own contentValues of a scope that publishes both", () => {
        const seen: Seen = {};
        renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={FORM_VALUES} schema={FORM_SCHEMA} />
                <Publish contextKey="contentValues" values={RECORD_VALUES} schema={RECORD_SCHEMA} />
                <Probe seen={seen} />
            </DataContextProvider>,
        );

        expect(seen.merged?.data.contentValues).toEqual({ values: RECORD_VALUES, schema: RECORD_SCHEMA });
        expect((seen.resolved as unknown as { text: string }).text).toBe("From the record");
    });

    it("lets a display nested in a form win with its own contentValues", () => {
        const seen: Seen = {};
        renderInStore(
            <DataContextProvider contextName="form" parent>
                <Publish contextKey="formValues" values={FORM_VALUES} schema={FORM_SCHEMA} />
                <DataContextProvider contextName="display" parent>
                    <Publish contextKey="contentValues" values={RECORD_VALUES} schema={RECORD_SCHEMA} />
                    <Probe seen={seen} />
                </DataContextProvider>
            </DataContextProvider>,
        );

        expect(seen.merged?.data.contentValues).toEqual({ values: RECORD_VALUES, schema: RECORD_SCHEMA });
        expect(seen.merged?.data.formValues).toEqual({ values: FORM_VALUES, schema: FORM_SCHEMA });
        expect(seen.byId).toEqual(RECORD_VALUES);
        expect(seen.schemaById).toEqual(RECORD_SCHEMA);
        expect((seen.resolved as unknown as { text: string }).text).toBe("From the record");
    });

    it("lets a form nested in a record page win with its live values", () => {
        const seen: Seen = {};
        renderInStore(
            <DataContextProvider contextName="record" parent>
                <Publish contextKey="contentValues" values={RECORD_VALUES} schema={RECORD_SCHEMA} />
                <DataContextProvider contextName="form" parent>
                    <Publish contextKey="formValues" values={FORM_VALUES} schema={FORM_SCHEMA} />
                    <Probe seen={seen} />
                </DataContextProvider>
            </DataContextProvider>,
        );

        expect(seen.merged?.data.contentValues).toEqual({ values: FORM_VALUES, schema: FORM_SCHEMA });
        expect(seen.byId).toEqual(FORM_VALUES);
        expect((seen.resolved as unknown as { text: string }).text).toBe("From the form");
    });
});

describe("withContextAliases", () => {
    it("adds contentValues from formValues when it is missing", () => {
        const data = { formValues: { values: FORM_VALUES, schema: FORM_SCHEMA } };
        expect(withContextAliases(data)).toEqual({ ...data, contentValues: data.formValues });
    });

    it("returns the same object when no alias applies", () => {
        const data = { contentValues: { values: RECORD_VALUES, schema: RECORD_SCHEMA }, formValues: { values: FORM_VALUES, schema: FORM_SCHEMA } };
        expect(withContextAliases(data)).toBe(data);
        const empty = {};
        expect(withContextAliases(empty)).toBe(empty);
    });
});
