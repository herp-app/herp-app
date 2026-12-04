import type { InternalAxiosRequestConfig } from "axios";
import { AxiosError, AxiosHeaders } from "axios";
import { describe, expect, it } from "vitest";
import { busyLine, deliveryRefusal } from "../../../../../test/util/appReviewFixtures";
import { messageOf, refusalOf } from "./appErrors";

/**
 * @file Spec of `messageOf`, the text of a failed request in the app admin pages. It takes the
 * message of the server answer, else the message of the error, else the fallback. And of
 * `refusalOf`, which splits a refusal with one problem per line into its head and its lines.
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

describe("refusalOf", () => {
    it("splits a refused delivery plan into its head and lines, a busy line included", () => {
        const lines = ["feature \"invoicing\" needs feature \"Billing\" of app \"Safety net\", which is not installed", busyLine("Safety net")];

        expect(refusalOf(deliveryRefusal(lines))).toEqual({ head: "The app cannot be delivered as asked:", lines });
    });

    it("splits the invalid configurations of a package", () => {
        expect(refusalOf("The app delivers 2 invalid configuration(s):\n- menu \"orders\": no parent\n- form \"order\": no entity")).toEqual({
            head: "The app delivers 2 invalid configuration(s):",
            lines: ["menu \"orders\": no parent", "form \"order\": no entity"],
        });
    });

    it("passes a one-line message and the pipe-separated migration text through as the head", () => {
        expect(refusalOf("The app is not reachable.")).toEqual({ head: "The app is not reachable.", lines: [] });
        const migrations = "The shipped migrations cannot be applied: migration \"a\" writes into \"b\" | migration \"c\" writes into \"d\"";
        expect(refusalOf(migrations)).toEqual({ head: migrations, lines: [] });
        expect(refusalOf("")).toEqual({ head: "", lines: [] });
    });
});
