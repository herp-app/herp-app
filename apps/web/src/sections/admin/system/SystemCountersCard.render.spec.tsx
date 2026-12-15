import type { ICounterInfo, IListResponse } from "herp-types";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import Axios, { AxiosHeaders } from "axios";
import { QueryClientProvider } from "@tanstack/react-query";
import { vi } from "vitest";
import { fireEvent, render, screen } from "../../../../test/util/test-utils";
import { queryClient } from "../../../utils/queryClient";
import SystemCountersCard from "./SystemCountersCard";

/**
 * @file Render tests of the counter card: the counters with their values, and the scoped counters
 * (`productSku:10:00`, one per product) folded under their base name until it is unfolded.
 */

vi.mock("../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string, replacer?: Record<string, unknown>) =>
        Object.entries(replacer ?? {}).reduce((text, [key, value]) => text.replace(key, String(value)), input),
}));

// The set-value form is a herp <Form>; its rendering is not what these tests look at.
vi.mock("../../../components/forms/Form", () => ({ default: () => null }));

const COUNTERS: Array<ICounterInfo> = [
    { name: "orderNumber", value: 57, kind: "serial" },
    {
        name: "productSku", value: 0, kind: "serial", label: "Variant number",
        scopes: [
            { name: "productSku:10:00", value: 412, kind: "serial", label: "Variant number" },
            { name: "productSku:20:12", value: 9, kind: "serial", label: "Variant number" },
        ],
    },
];

function respond(data: unknown): AxiosResponse<unknown> {
    const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
    return { data, status: 200, statusText: "", headers: {}, config };
}

beforeEach(() => {
    const list: IListResponse<ICounterInfo> = { data: COUNTERS, length: COUNTERS.length };
    vi.spyOn(Axios, "get").mockImplementation((async () => respond(list)) as unknown as typeof Axios.get);
});

afterEach(() => {
    queryClient.clear();
    vi.restoreAllMocks();
});

const renderCard = () => render(<QueryClientProvider client={queryClient}><SystemCountersCard /></QueryClientProvider>);

describe("SystemCountersCard", () => {
    it("lists the counters with their values and folds the scoped ones under their base name", async () => {
        renderCard();

        expect(await screen.findByText("orderNumber")).toBeTruthy();
        expect(screen.getByText("57")).toBeTruthy();
        expect(screen.getByText("Variant number")).toBeTruthy();
        expect(screen.getByText("2 scope(s)")).toBeTruthy();
        expect(screen.queryByText("10:00")).toBeNull();
    });

    it("shows the scoped counters with their values when unfolded", async () => {
        renderCard();

        fireEvent.click(await screen.findByLabelText("Expand"));

        expect(screen.getByText("10:00")).toBeTruthy();
        expect(screen.getByText("412")).toBeTruthy();
        expect(screen.getByText("20:12")).toBeTruthy();
        fireEvent.click(screen.getByLabelText("Collapse"));
        expect(screen.queryByText("10:00")).toBeNull();
    });
});
