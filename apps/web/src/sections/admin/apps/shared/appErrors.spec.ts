import type { InternalAxiosRequestConfig } from "axios";
import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";
import { messageOf } from "./appErrors";

/**
 * @file Spec of `messageOf`, the text of a failed request in the app admin pages. It takes the
 * message of the server answer, else the message of the error, else the fallback.
 */

const config: InternalAxiosRequestConfig = { headers: new AxiosHeaders() };

const axiosError = (data: unknown): AxiosError =>
    new AxiosError("Request failed with status code 400", AxiosError.ERR_BAD_REQUEST, config, undefined, {
        data, status: 400, statusText: "", headers: {}, config,
    });

describe("messageOf", () => {
    it("takes the message of the server answer", () => {
        expect(messageOf(axiosError({ message: "The port is taken." }), "Fallback")).toBe("The port is taken.");
    });

    it("takes the message of the request error when the answer has none", () => {
        expect(messageOf(axiosError({}), "Fallback")).toBe("Request failed with status code 400");
        expect(messageOf(axiosError(undefined), "Fallback")).toBe("Request failed with status code 400");
    });

    it("takes the message of any other error", () => {
        expect(messageOf(new Error("Broken"), "Fallback")).toBe("Broken");
    });

    it("takes the fallback for anything that is no error", () => {
        expect(messageOf("text", "Fallback")).toBe("Fallback");
        expect(messageOf(undefined, "Fallback")).toBe("Fallback");
    });
});
