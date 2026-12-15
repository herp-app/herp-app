import type { ReactNode } from "react";
import { useEffect } from "react";
import { describe, it, expect, afterEach } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { DataContextProvider, syncableData } from "./DataContext";
import { FormInstanceContext } from "../../components/forms/formContext/atoms";
import { channelKey, isChannelKey } from "./channelKey";
import { useContextChannel, useSetContextChannel } from "./contextChannel";

/**
 * @file Spec of the widget channels: a namespaced key in the data context through which widgets,
 * also of different apps, share a passing state (e.g. "a price provider is computing"). Each writer
 * sets or removes only its own entry. Inside a form the channel belongs to that form, so two forms
 * in one scope do not see each other. A channel never reaches a synced document.
 */

type State = { state: string };
const NAMESPACE = "ordermanagement.price";

interface Seen {
    entries?: Readonly<Record<string, State>>;
    set?: (entry: string, value: State | null) => void;
}

/** Writes what the reader sees and the writer into `seen`. */
function Probe({ seen }: { seen: Seen }) {
    seen.entries = useContextChannel<State>(NAMESPACE);
    seen.set = useSetContextChannel<State>(NAMESPACE);
    return null;
}

/** Writes one entry when it mounts. */
function Writer({ entry, value }: { entry: string; value: State }) {
    const set = useSetContextChannel<State>(NAMESPACE);
    useEffect(() => {
        set(entry, value);
    }, [set, entry, value]);
    return null;
}

function inForm(formId: string, children: ReactNode) {
    return <FormInstanceContext.Provider value={formId}>{children}</FormInstanceContext.Provider>;
}

function renderInScope(children: ReactNode) {
    return render(
        <Provider store={createStore()}>
            <DataContextProvider contextName="tab" parent>{children}</DataContextProvider>
        </Provider>,
    );
}

afterEach(() => cleanup());

describe("widget channels", () => {
    it("lets a widget read what another widget of the same form wrote, entry by entry", () => {
        const reader: Seen = {};
        const writer: Seen = {};
        renderInScope(inForm("form-a", <><Probe seen={reader} /><Probe seen={writer} /></>));

        expect(reader.entries).toEqual({});
        act(() => writer.set!("App.1:calculation", { state: "computing" }));
        act(() => writer.set!("App.2:other", { state: "computing" }));
        expect(reader.entries).toEqual({ "App.1:calculation": { state: "computing" }, "App.2:other": { state: "computing" } });

        act(() => writer.set!("App.1:calculation", null));
        expect(reader.entries).toEqual({ "App.2:other": { state: "computing" } });
    });

    it("keeps the channel of one form apart from another form in the same scope", () => {
        const formA: Seen = {};
        const formB: Seen = {};
        const computing = { state: "computing" };
        renderInScope(<>
            {inForm("form-a", <><Writer entry="App.1:calculation" value={computing} /><Probe seen={formA} /></>)}
            {inForm("form-b", <Probe seen={formB} />)}
        </>);

        expect(formA.entries).toEqual({ "App.1:calculation": computing });
        expect(formB.entries).toEqual({});
    });

    it("finds a channel written in a parent scope", () => {
        const inner: Seen = {};
        const computing = { state: "computing" };
        renderInScope(<>
            <Writer entry="App.1:calculation" value={computing} />
            <DataContextProvider contextName="inner" parent><Probe seen={inner} /></DataContextProvider>
        </>);

        expect(inner.entries).toEqual({ "App.1:calculation": computing });
    });

    it("never syncs a channel", () => {
        const key = channelKey(NAMESPACE, "form-a");
        expect(isChannelKey(key)).toBe(true);
        expect(isChannelKey("formValues")).toBe(false);
        // `admin` has no contract, so it syncs; the channel next to it does not.
        expect(Object.keys(syncableData({
            admin: { values: { _hid: "" }, schema: {} },
            [key]: { values: { _hid: "" }, schema: {} },
        }))).toEqual(["admin"]);
    });
});
