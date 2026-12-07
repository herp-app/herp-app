import type { IElementTextVariant, ISchema, IValues } from "herp-types";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { useEffect } from "react";
import { DataContextProvider, useDataContextSet } from "../../app/dataContext/DataContext";
import LayoutText from "./LayoutText";

/**
 * @file Spec of the layout element text: its body resolves context pills like every other text with
 * pills (useResolvedText). An `error:` pill without a value shows no text, never the raw template.
 */

const VALUES = { _hid: "", name: "Ada" } as unknown as IValues;

function Publish() {
    const [setContext] = useDataContextSet("formValues");
    useEffect(() => {
        setContext(VALUES, {} as ISchema);
    }, [setContext]);
    return null;
}

function renderText(body: string) {
    const text = { body, wrapper: "none" } as IElementTextVariant;
    return render(
        <Provider store={createStore()}>
            <DataContextProvider contextName="form" parent>
                <Publish />
                <LayoutText text={text} />
            </DataContextProvider>
        </Provider>,
    );
}

afterEach(() => cleanup());

describe("<LayoutText>", () => {
    it("shows the body with its pills resolved", async () => {
        const { container } = renderText("Hello {{context(formValues:/name;defaultValue:-)}}");
        await waitFor(() => expect(container.textContent).toContain("Hello Ada"));
    });

    it("shows no raw template for an error pill without a value", async () => {
        const { container } = renderText("Hello {{context(formValues:/missing;error:Missing)}}");
        // Give the resolver the time to settle.
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(container.textContent).not.toContain("{{");
    });
});
