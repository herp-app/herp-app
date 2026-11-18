import type { IBundle, IListResponse, ISchema } from "herp-types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import { DataContextProvider, useDataContextSchemaById } from "../../../../app/dataContext/DataContext";
import { DisplayDesignerScopePublisher } from "./DisplayDesignerInner";

/**
 * @file The display designer publishes a `contentId` key for the pill picker. Its reference type is
 * the content type of the display's entity, built from the bundle NAME
 * (`Content__<name>__<entity>`), while the entity keeps its bundle as a hid. A type with the bundle
 * hid in it is never built. An unknown bundle hid, a bundle list that is not there yet and an
 * entity without a name give the generic `Content` type.
 */

const ORDERMANAGEMENT_HID = "Bundle.6179165c20b32aa362bfba11";
const UNKNOWN_HID = "Bundle.6179165c20b32aa362bfba19";

const BUNDLES: IListResponse<IBundle> = {
    data: [{ _hid: ORDERMANAGEMENT_HID, type: "bundle", name: "ordermanagement", label: "Order management" }],
    length: 1,
};

const { CONFIG } = vi.hoisted(() => ({
    CONFIG: {} as Record<string, unknown>,
}));

vi.mock("../../../../utils/useConfiguration", () => ({
    default: (path?: string) => {
        const data = path ? CONFIG[path] : undefined;
        return { data, status: data === undefined ? "loading" : "success", error: null };
    },
}));

/** The reference type of the published `contentId` field, or "(none)" when nothing is published. */
function referenceTypeOf(schema: ISchema | undefined): string {
    const reference = schema?.contentId?.reference;
    return reference && typeof reference === "object" && "type" in reference ? String(reference.type) : "(none)";
}

function ContentIdType() {
    const schema = useDataContextSchemaById("contentId");
    return <span data-testid="content-id-type">{referenceTypeOf(schema)}</span>;
}

function publish(entityBundle: unknown, entityName: string | undefined): string {
    render(
        <Provider store={createStore()}>
            <DataContextProvider contextName="displayDesignerScope">
                <DisplayDesignerScopePublisher entityFields={{}} entityBundle={entityBundle} entityName={entityName} />
                <ContentIdType />
            </DataContextProvider>
        </Provider>,
    );
    return screen.getByTestId("content-id-type").textContent ?? "";
}

afterEach(() => {
    cleanup();
    for (const key of Object.keys(CONFIG)) delete CONFIG[key];
});

describe("DisplayDesignerScopePublisher contentId type", () => {
    it("builds the type from the bundle name for a bundle hid", () => {
        CONFIG["/bundles"] = BUNDLES;

        expect(publish(ORDERMANAGEMENT_HID, "inquiry")).toBe("Content__ordermanagement__inquiry");
    });

    it("builds the type from the name of a populated bundle", () => {
        expect(publish({ _hid: ORDERMANAGEMENT_HID, name: "ordermanagement" }, "inquiry")).toBe("Content__ordermanagement__inquiry");
    });

    it("gives the generic type for a bundle hid the list does not hold", () => {
        CONFIG["/bundles"] = BUNDLES;

        expect(publish(UNKNOWN_HID, "inquiry")).toBe("Content");
    });

    it("gives the generic type while the bundle list loads", () => {
        expect(publish(ORDERMANAGEMENT_HID, "inquiry")).toBe("Content");
    });

    it("gives the generic type for an entity without a name", () => {
        CONFIG["/bundles"] = BUNDLES;

        expect(publish(ORDERMANAGEMENT_HID, undefined)).toBe("Content");
    });
});
