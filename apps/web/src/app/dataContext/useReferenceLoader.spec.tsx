import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import type { IValues } from "herp-types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import Axios, { AxiosError } from "axios";
import { Provider, createStore } from "jotai";
import { useEffect } from "react";
import { queryClient } from "../../utils/queryClient";
import { DataContextProvider, useDataContextSet } from "./DataContext";
import useDataContextResolver from "./useDataContextResolver";

/**
 * @file Render spec of the reference loader behind useDataContextResolver: a context path that
 * follows a hid the cache does not hold loads that record once (for every consumer together),
 * the expression then resolves, and a record that cannot be loaded keeps the expression waiting
 * without asking again. A designer save (invalidation) or a consumer that comes back refreshes a
 * record, and an invalidation also asks again for a failed one. The resolver names the records
 * that failed, so a text can stop waiting for them.
 */

const ENTITY = "Entity.6b0530446ace1f78f83d85f6";
const GONE = "Entity.6b05304453f60e44c3b5be54";
const DUE = "Field__dateOnly.6b053044e1b73022b9103c58";
const START = "Field__date.6b053044d42d0b407e89f7d8";
const END = "Field__date.6b053045105883d1cfbcfbf1";

const GONE_VALUES = { entity: GONE };
const ENTITY_VALUES = { entity: ENTITY };

const hidsOf = (path: string) => `{{context(formValues:${path};defaultValue:Could not resolve formValues:${path} ;hids)}}`;

/** Publishes `values` as formValues in the enclosing data context. */
function PublishForm({ values }: { values: Record<string, unknown> }) {
    const [setContext] = useDataContextSet("formValues");
    useEffect(() => {
        setContext({ _hid: "", ...values } as unknown as IValues, {});
    }, [setContext, values]);
    return null;
}

/** Shows what a template resolves to, or what it waits for. */
function Probe({ id, template }: { id: string; template: string }) {
    const { resolved, unresolved, error } = useDataContextResolver({ _hid: "", t: template } as unknown as IValues);
    const waits = (unresolved ?? []).length > 0;
    return <span data-testid={id}>{error ? `error: ${error}` : waits ? "waiting" : JSON.stringify(resolved?.t)}</span>;
}

/** Shows the hids whose record could not be loaded. */
function FailedProbe({ id, template }: { id: string; template: string }) {
    const { failedReferences } = useDataContextResolver({ _hid: "", t: template } as unknown as IValues);
    return <span data-testid={id}>{(failedReferences ?? []).join(",")}</span>;
}

const invalidateEntities = () => act(async () => {
    await queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey?.[0] ?? "").startsWith("/entities") });
});

describe("useDataContextResolver loads the records a path follows", () => {
    const originalAdapter = Axios.defaults.adapter;
    let requests: string[];
    let quietStatuses: unknown[];
    let entityFields: Record<string, { _hid: string; fieldType: string }>;
    let goneExists: boolean;
    let entityLabel: string | undefined;
    // How long the fake api takes to answer a missing record.
    let missingDelay: number;

    beforeEach(() => {
        requests = [];
        quietStatuses = [];
        entityFields = { due: { _hid: DUE, fieldType: "dateOnly" }, start: { _hid: START, fieldType: "date" } };
        goneExists = false;
        entityLabel = undefined;
        missingDelay = 0;
        const adapter: AxiosAdapter = async (config: InternalAxiosRequestConfig) => {
            const url = String(config.url).replace(/^.*?(\/entities\/)/, "$1");
            requests.push(url);
            quietStatuses.push((config as InternalAxiosRequestConfig & { quietStatuses?: unknown }).quietStatuses);
            if (url === `/entities/${ENTITY}`) {
                const data = { _hid: ENTITY, name: "tasks", fields: entityFields, ...(entityLabel ? { label: entityLabel } : {}) };
                return { data, status: 200, statusText: "OK", headers: {}, config };
            }
            if (url === `/entities/${GONE}` && goneExists) {
                const fields = { due: { _hid: DUE, fieldType: "dateOnly" } };
                return { data: { _hid: GONE, name: "late", fields }, status: 200, statusText: "OK", headers: {}, config };
            }
            if (missingDelay > 0) await new Promise((resolve) => setTimeout(resolve, missingDelay));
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

    function renderWith(values: Record<string, unknown>, probes: Array<[string, string]>) {
        return render(
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <PublishForm values={values} />
                    {probes.map(([id, template]) => <Probe key={id} id={id} template={template} />)}
                </DataContextProvider>
            </Provider>,
        );
    }

    it("loads the entity once and then resolves the hids of its fields", async () => {
        renderWith({ entity: ENTITY }, [
            ["fields", hidsOf("/entity/fields")],
            ["name", "{{context(formValues:/entity/name;defaultValue:Could not resolve formValues:/entity/name )}}"],
        ]);
        await waitFor(() => expect(screen.getByTestId("fields").textContent).toBe(JSON.stringify([DUE, START])));
        expect(screen.getByTestId("name").textContent).toBe(JSON.stringify("tasks"));
        expect(requests).toEqual([`/entities/${ENTITY}`]);
        // A record the user may not read is no log entry, the expression just waits.
        expect(quietStatuses).toEqual([[403]]);
    });

    it("loads the record also for an error pill that stops the resolving", async () => {
        renderWith({ entity: ENTITY }, [["name", "{{context(formValues:/entity/name;error:Pick an entity)}}"]]);
        await waitFor(() => expect(screen.getByTestId("name").textContent).toBe(JSON.stringify("tasks")));
        expect(requests).toEqual([`/entities/${ENTITY}`]);
    });

    it("keeps waiting for a record that cannot be loaded and does not ask again", async () => {
        const store = createStore();
        const tree = (probes: Array<[string, string]>) => (
            <Provider store={store}>
                <DataContextProvider contextName="root">
                    <PublishForm values={GONE_VALUES} />
                    {probes.map(([id, template]) => <Probe key={id} id={id} template={template} />)}
                </DataContextProvider>
            </Provider>
        );
        const { rerender } = render(tree([["fields", hidsOf("/entity/fields")]]));
        await waitFor(() => expect(requests).toEqual([`/entities/${GONE}`]));
        // Longer than react-query's first retry delay (1 s): no retry either.
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1200)); });
        expect(screen.getByTestId("fields").textContent).toBe("waiting");
        // A consumer that comes later does not ask again.
        rerender(tree([["fields", hidsOf("/entity/fields")], ["name", hidsOf("/entity/name")]]));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });
        expect(screen.getByTestId("name").textContent).toBe("waiting");
        expect(requests).toEqual([`/entities/${GONE}`]);
    });

    it("names a record that cannot be loaded as failed, and no longer after it loads", async () => {
        render(
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <PublishForm values={GONE_VALUES} />
                    <FailedProbe id="failed" template={hidsOf("/entity/fields")} />
                </DataContextProvider>
            </Provider>,
        );
        await waitFor(() => expect(screen.getByTestId("failed").textContent).toBe(GONE));
        goneExists = true;
        await invalidateEntities();
        await waitFor(() => expect(screen.getByTestId("failed").textContent).toBe(""));
    });

    it("keeps a failed record failed while an invalidation asks again", async () => {
        render(
            <Provider store={createStore()}>
                <DataContextProvider contextName="root">
                    <PublishForm values={GONE_VALUES} />
                    <FailedProbe id="failed" template={hidsOf("/entity/fields")} />
                </DataContextProvider>
            </Provider>,
        );
        await waitFor(() => expect(screen.getByTestId("failed").textContent).toBe(GONE));
        missingDelay = 30;
        const seen: string[] = [];
        const observer = new MutationObserver(() => seen.push(screen.getByTestId("failed").textContent ?? ""));
        observer.observe(screen.getByTestId("failed"), { childList: true, characterData: true, subtree: true });
        // Look while the second request still runs, not only after it.
        let asking: Promise<void> = Promise.resolve();
        act(() => { asking = queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey?.[0] ?? "").startsWith("/entities") }); });
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
        seen.push(screen.getByTestId("failed").textContent ?? "");
        await act(async () => { await asking; await new Promise((resolve) => setTimeout(resolve, 20)); });
        observer.disconnect();
        expect(requests.filter((url) => url === `/entities/${GONE}`)).toHaveLength(2);
        expect(seen).not.toContain("");
        expect(screen.getByTestId("failed").textContent).toBe(GONE);
    });

    it("refreshes a loaded record when a designer save invalidates its endpoint", async () => {
        renderWith({ entity: ENTITY }, [["fields", hidsOf("/entity/fields")]]);
        await waitFor(() => expect(screen.getByTestId("fields").textContent).toBe(JSON.stringify([DUE, START])));
        // The admin adds a date field in the entity designer and saves.
        entityFields = { ...entityFields, end: { _hid: END, fieldType: "date" } };
        // The same invalidation DesignerSave sends after a save.
        await invalidateEntities();
        await waitFor(() => expect(screen.getByTestId("fields").textContent).toBe(JSON.stringify([DUE, START, END])));
        expect(requests).toEqual([`/entities/${ENTITY}`, `/entities/${ENTITY}`]);
    });

    it("asks again for a record that failed once its endpoint is invalidated", async () => {
        renderWith(GONE_VALUES, [["fields", hidsOf("/entity/fields")]]);
        await waitFor(() => expect(requests).toEqual([`/entities/${GONE}`]));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(screen.getByTestId("fields").textContent).toBe("waiting");
        // The record is saved later (or the network is back).
        goneExists = true;
        await invalidateEntities();
        await waitFor(() => expect(screen.getByTestId("fields").textContent).toBe(JSON.stringify([DUE])));
    });

    it("refreshes a cached record when a new consumer comes back to it", async () => {
        const store = createStore();
        const tree = (probes: Array<[string, string]>) => (
            <Provider store={store}>
                <DataContextProvider contextName="root">
                    <PublishForm values={ENTITY_VALUES} />
                    {probes.map(([id, template]) => <Probe key={id} id={id} template={template} />)}
                </DataContextProvider>
            </Provider>
        );
        const { rerender } = render(tree([["fields", hidsOf("/entity/fields")]]));
        await waitFor(() => expect(screen.getByTestId("fields").textContent).toBe(JSON.stringify([DUE, START])));
        // The admin leaves the designer: nobody reads the entity, so a save does not load it.
        rerender(tree([]));
        await invalidateEntities();
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(requests).toEqual([`/entities/${ENTITY}`]);
        // Its query is dropped meanwhile.
        queryClient.clear();
        entityFields = { ...entityFields, end: { _hid: END, fieldType: "date" } };
        // And comes back.
        rerender(tree([["fields", hidsOf("/entity/fields")]]));
        await waitFor(() => expect(screen.getByTestId("fields").textContent).toBe(JSON.stringify([DUE, START, END])));
        expect(requests).toEqual([`/entities/${ENTITY}`, `/entities/${ENTITY}`]);
    });

    it("uses a record react-query already holds without a request", async () => {
        queryClient.setQueryData([`/entities/${ENTITY}`], { _hid: ENTITY, name: "tasks", fields: { due: { _hid: DUE, fieldType: "dateOnly" } } });
        renderWith(ENTITY_VALUES, [["fields", hidsOf("/entity/fields")]]);
        // At once, not only when that record turns stale.
        await waitFor(() => expect(screen.getByTestId("fields").textContent).toBe(JSON.stringify([DUE])), { timeout: 200 });
        expect(requests).toEqual([]);
    });

    it("keeps each of several records under its own hid", async () => {
        goneExists = true;
        // One consumer that follows two hids.
        renderWith({ entity: ENTITY, other: GONE }, [[
            "both",
            "{{context(formValues:/entity/name;defaultValue:Could not resolve formValues:/entity/name )}} and "
            + "{{context(formValues:/other/name;defaultValue:Could not resolve formValues:/other/name )}}",
        ]]);
        await waitFor(() => expect(screen.getByTestId("both").textContent).toBe(JSON.stringify("tasks and late")));
        expect([...requests].sort()).toEqual([`/entities/${ENTITY}`, `/entities/${GONE}`].sort());
    });

    it("keeps a read record fresh also while an error pill stops on a later segment", async () => {
        renderWith(ENTITY_VALUES, [["label", "{{context(formValues:/entity/label;error:Give the entity a label)}}"]]);
        await waitFor(() => expect(requests).toEqual([`/entities/${ENTITY}`]));
        await waitFor(() => expect(screen.getByTestId("label").textContent).toBe("error: Give the entity a label"));
        // The admin gives the entity a label and saves.
        entityLabel = "Tasks";
        await invalidateEntities();
        await waitFor(() => expect(screen.getByTestId("label").textContent).toBe(JSON.stringify("Tasks")));
    });

    it("loads nothing for a path that never meets a hid", async () => {
        renderWith({ entity: ENTITY, title: "Plan" }, [["title", "{{context(formValues:/title)}}"]]);
        await waitFor(() => expect(screen.getByTestId("title").textContent).toBe(JSON.stringify("Plan")));
        await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
        expect(requests).toEqual([]);
    });
});
