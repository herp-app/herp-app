import type { ISystemLogMessage } from "herp-types";
import type { AxiosResponse } from "axios";
import Axios from "axios";
import { vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "../../../../../../test/util/test-utils";
import ResolveJobButton from "./ResolveJobButton";

/**
 * @file Render spec of the resolve action of a workflow run whose undo failed: it asks first,
 * posts the resolve request, reports the outcome to the system log bar, reloads through its
 * caller and keeps its clicks away from the list row it sits in.
 */

vi.mock("../../../../../components/translation/Translation", () => ({
    default: ({ children }: { children: string }) => <>{children}</>,
    t: (input: string) => input,
    useT: () => (input: string) => input,
}));

const added: ISystemLogMessage[] = [];
vi.mock("../../../../../components/systemLogMessages/SystemLogMessagesContext", () => ({
    useSystemLogMessage: () => ({ addMessage: (message: ISystemLogMessage) => { added.push(message); } }),
}));

const JOB_ID = "WorkflowJob.6acdbad5d35ae2c62c534ca9";

function answer(resolved: boolean): Promise<AxiosResponse<{ resolved: boolean }>> {
    return Promise.resolve({ data: { resolved } } as AxiosResponse<{ resolved: boolean }>);
}

describe("ResolveJobButton", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        added.length = 0;
    });

    it("confirms, resolves the run, reports it and lets the caller reload — without selecting the row", async () => {
        const post = vi.spyOn(Axios, "post").mockImplementation((() => answer(true)) as unknown as typeof Axios.post);
        const onResolved = vi.fn();
        const onRow = vi.fn();
        render(<div onClick={onRow}><ResolveJobButton compact jobId={JOB_ID} onResolved={onResolved} /></div>);

        fireEvent.click(screen.getByRole("button"));
        expect(screen.getByText("Resolve this run")).toBeTruthy();
        expect(post).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
        await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
        expect(post).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/workflows/jobs/${JOB_ID}/resolve$`)));
        expect(added.map(message => [message.variant, message.message])).toEqual([
            ["success", "Marked the run as resolved — the workflow can run again for its record"],
        ]);
        expect(onRow).not.toHaveBeenCalled();
    });

    it("says so when there is nothing left to resolve", async () => {
        vi.spyOn(Axios, "post").mockImplementation((() => answer(false)) as unknown as typeof Axios.post);
        const onResolved = vi.fn();
        render(<ResolveJobButton jobId={JOB_ID} onResolved={onResolved} />);

        fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
        fireEvent.click(screen.getAllByRole("button", { name: "Resolve" }).at(-1)!);
        await waitFor(() => expect(onResolved).toHaveBeenCalledTimes(1));
        expect(added.map(message => message.variant)).toEqual(["info"]);
    });

    it("cancelling sends nothing", () => {
        const post = vi.spyOn(Axios, "post");
        render(<ResolveJobButton jobId={JOB_ID} onResolved={vi.fn()} />);

        fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(post).not.toHaveBeenCalled();
    });
});
