import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Provider, createStore } from "jotai";
import axios from "axios";

/**
 * @file Spec that the server availability bar, which mounts outside the login and the translation
 * loader, reports none of its texts as missing translations: before the translations are loaded
 * every key looks missing, and before the login the report only earns a 401.
 */

vi.mock("./useServerAvailabilityListener", () => ({ default: () => undefined }));

const { default: ServerAvailabilityBar } = await import("./ServerAvailabilityBar");

afterEach(() => {
    vi.restoreAllMocks();
    cleanup();
});

describe("<ServerAvailabilityBar>", () => {
    it("reports no missing translation keys while the translations are not loaded", () => {
        const post = vi.spyOn(axios, "post").mockResolvedValue({ data: "" });
        render(<Provider store={createStore()}><ServerAvailabilityBar /></Provider>);
        const reports = post.mock.calls.filter(([url]) => String(url).includes("/translations/"));
        expect(reports).toEqual([]);
    });
});
