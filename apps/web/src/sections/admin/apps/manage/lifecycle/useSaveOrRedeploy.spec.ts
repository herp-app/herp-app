import type { FormActionRef } from "../../../../../components/forms/FormAction";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import useSaveOrRedeploy from "./useSaveOrRedeploy";

/**
 * @file Spec of the save logic the ports dialog and the sidecars dialog share. "Save" writes the
 * values and says so. "Save & redeploy" writes, redeploys and closes. A failure shows its reason
 * and neither redeploys nor closes. Closing forgets the messages.
 */

type Values = { host: number };

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };
const refusal = (message: string): AxiosError => {
    const response: AxiosResponse<unknown> = { data: { message }, status: 400, statusText: "", headers: {}, config };
    return new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, response);
};

/** Mounts the hook and a form stand-in that submits these values when the hook asks it to save. */
const mount = (handlers: { write?: (values: Values) => Promise<void>; onRedeploy?: () => Promise<void> } = {}) => {
    const write = vi.fn<(values: Values) => Promise<void>>(handlers.write ?? (async () => undefined));
    const onRedeploy = vi.fn<() => Promise<void>>(handlers.onRedeploy ?? (async () => undefined));
    const onClose = vi.fn<() => void>();
    const hook = renderHook(() => useSaveOrRedeploy<Values>({ write, onRedeploy, onClose, errorFallback: "Could not save" }));
    /** Lets the submit of the form stand-in end. */
    let finish: () => void = () => undefined;
    const form: FormActionRef = {
        saved: (callback?: (success: boolean) => void) => {
            void hook.result.current.submit({ host: 1445 }).then(() => new Promise<void>((resolve) => { finish = resolve; })).then(() => callback?.(true));
        },
    } as FormActionRef;
    (hook.result.current.actionRef as { current: FormActionRef | null }).current = form;
    return { ...hook, write, onRedeploy, onClose, finish: () => finish() };
};

describe("useSaveOrRedeploy", () => {
    it("writes the values and says that they are saved", async () => {
        const { result, write, onRedeploy, onClose, finish } = mount();

        await act(async () => { result.current.save("save"); });

        expect(result.current.busy).toBe("save");
        expect(write).toHaveBeenCalledWith({ host: 1445 });
        expect(result.current.saved).toBe(true);
        expect(result.current.error).toBeUndefined();
        expect(onRedeploy).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();

        await act(async () => { finish(); });
        expect(result.current.busy).toBeUndefined();
    });

    it("writes, redeploys and closes", async () => {
        const order: Array<string> = [];
        const { result, write, onRedeploy, onClose } = mount({
            write: async () => { order.push("write"); },
            onRedeploy: async () => { order.push("redeploy"); },
        });

        await act(async () => { result.current.save("saveRedeploy"); });

        expect(order).toEqual(["write", "redeploy"]);
        expect(write).toHaveBeenCalledTimes(1);
        expect(onRedeploy).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(result.current.saved).toBe(false);
    });

    it("shows the reason of a write that failed and does not redeploy", async () => {
        const { result, onRedeploy, onClose } = mount({ write: async () => { throw refusal("Host port 1445 is taken."); } });

        await act(async () => { result.current.save("saveRedeploy"); });

        expect(result.current.error).toBe("Host port 1445 is taken.");
        expect(result.current.saved).toBe(false);
        expect(onRedeploy).not.toHaveBeenCalled();
        expect(onClose).not.toHaveBeenCalled();
    });

    it("takes the fallback for a failure without a message and stays open when the redeploy fails", async () => {
        const { result, onClose } = mount({ onRedeploy: async () => { throw "broken"; } });

        await act(async () => { result.current.save("saveRedeploy"); });

        expect(result.current.error).toBe("Could not save");
        expect(onClose).not.toHaveBeenCalled();
    });

    it("forgets the last message with the next save", async () => {
        let fail = true;
        const { result } = mount({ write: async () => { if (fail) { throw refusal("Refused."); } } });
        await act(async () => { result.current.save("save"); });
        expect(result.current.error).toBe("Refused.");

        fail = false;
        await act(async () => { result.current.save("save"); });

        expect(result.current.error).toBeUndefined();
        expect(result.current.saved).toBe(true);
    });

    it("forgets the messages when it closes and tells the host", async () => {
        const { result, onClose } = mount();
        await act(async () => { result.current.save("save"); });
        expect(result.current.saved).toBe(true);

        act(() => result.current.close());

        expect(result.current.saved).toBe(false);
        expect(result.current.busy).toBeUndefined();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("returns the same callbacks on every render", () => {
        const { result, rerender } = mount();
        const { submit, save, close } = result.current;

        rerender();

        expect(result.current.submit).toBe(submit);
        expect(result.current.save).toBe(save);
        expect(result.current.close).toBe(close);
    });
});
