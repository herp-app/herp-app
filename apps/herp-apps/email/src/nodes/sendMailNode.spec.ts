import { describe, expect, it } from "@jest/globals";
import type { IAppNodeConfiguration } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { MailService, ISendRequest } from "../mails/mailService.js";
import type { ISendMailConfig, ISendMailInputs, ISendMailOutputs } from "./sendMailNode.js";
import { readAttachments, readParent, registerSendMailNode } from "./sendMailNode.js";

/**
 * @file Specs of the sendMail node: what it hands the mail service from the
 * engine request (the job's tenant, user and run key included), what it
 * refuses, and how it reads attachments.
 */

type Handler = Parameters<HerpAppNode<ISendMailInputs, ISendMailOutputs, ISendMailConfig>["onExecute"]>[0];
type Request = Parameters<Handler>[0];

function setup() {
    let handler: Handler | undefined;
    const host = {
        node: <TInputs, TOutputs extends Record<string, unknown>, TConfig>(_configuration: IAppNodeConfiguration) =>
            ({ onExecute: (callback: Handler) => { handler = callback; } }) as unknown as HerpAppNode<TInputs, TOutputs, TConfig>,
    };
    const requests: ISendRequest[] = [];
    const mails = {
        send: async (request: ISendRequest) => {
            requests.push(request);
            return { mail: "Content__email__mail.1", thread: "Content__email__mailThread.1", messageId: "<m@x>", accepted: [], rejected: [] };
        },
    } as unknown as MailService;
    registerSendMailNode(host, mails);
    return { run: (request: Partial<Request>) => handler!({
        jobId: "job-1", nodeId: "send", idempotencyKey: "job-1:send", callback: { jobId: "job-1", token: "t" },
        config: {}, inputs: {}, ...request,
    } as Request), requests };
}

describe("sendMail node", () => {

    it("hands the service the template, the mailbox, the record, the run key, the job's tenant and its user", async () => {
        const { run, requests } = setup();

        const result = await run({
            config: { templateKey: " offerMail ", template: "Content__email__emailTemplate.1" },
            inputs: {
                mailboxKey: "sales", to: "kunde@example.org", data: { number: "A-1" }, overrides: '{"intro":"Hallo"}',
                attachments: "Content__system__assets.offer", parent: " Content__email__mail.0 ",
            },
            tenant: "Content__system__tenants.2", caller: "Content__system__users.7",
        });

        expect(result).toEqual({ outputs: expect.objectContaining({ mail: "Content__email__mail.1", messageId: "<m@x>" }) });
        expect(requests[0]).toMatchObject({
            // The key wins over a pinned record.
            template: { key: "offerMail" }, mailboxKey: "sales", to: "kunde@example.org", data: { number: "A-1" },
            overrides: { intro: "Hallo" }, attachments: ["Content__system__assets.offer"], parent: "Content__email__mail.0",
            idempotencyKey: "job-1:send", tenant: "Content__system__tenants.2", caller: "Content__system__users.7",
        });
    });

    it("refuses a run without a template or a mailbox", async () => {
        const { run } = setup();

        await expect(run({ inputs: { mailboxKey: "sales" } })).rejects.toThrow(/a template key \(or a pinned template\) is required/);
        await expect(run({ config: { templateKey: "offerMail" } })).rejects.toThrow(/a mailbox key is required/);
    });
});

describe("readParent", () => {

    it("reads a hid or a populated mail record", () => {
        expect(readParent(" Content__email__mail.1 ")).toBe("Content__email__mail.1");
        expect(readParent({ _hid: "Content__email__mail.1", mailSubject: "Hi" })).toBe("Content__email__mail.1");
        expect(readParent(" ")).toBeUndefined();
        expect(readParent(undefined)).toBeUndefined();
    });

    it("fails rather than sending a reply unthreaded", () => {
        expect(() => readParent(42)).toThrow("Not a mail: 42");
        expect(() => readParent(["Content__email__mail.1"])).toThrow(/Not a mail/);
    });
});

describe("readAttachments", () => {

    it("reads one hid, a list and populated asset records", () => {
        expect(readAttachments(undefined)).toEqual([]);
        expect(readAttachments("Content__system__assets.1")).toEqual(["Content__system__assets.1"]);
        expect(readAttachments(["Content__system__assets.1", { _hid: "Content__system__assets.2" }])).toEqual(["Content__system__assets.1", "Content__system__assets.2"]);
    });

    it("refuses what is no attachment", () => {
        expect(() => readAttachments([42])).toThrow("Not an attachment: 42");
    });
});
