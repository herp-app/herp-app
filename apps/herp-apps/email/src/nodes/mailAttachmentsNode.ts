import type { IAppFileReference, IAppNodeConfiguration, IField } from "herp-types";
import type { HerpAppNode } from "herp-app";
import type { Readable } from "node:stream";
import type { MailAttachments } from "../attachments/mailAttachments.js";
import type { IAttachmentInfo } from "../receive/parseMail.js";
import { readParent } from "./sendMailNode.js";

/**
 * @file The workflow node "Mail attachments": loads the attachments of a mail
 * from its mail server and hands them on as files. What becomes of them is the
 * workflow's decision — "Add asset" keeps the ones it wants, in the field and
 * under the asset type it names; nothing is stored here.
 */

const BUNDLE = "Bundle.6adbdc445f549b792fddbfa1";

export const NODE_NAME = "mailAttachments";

export interface IMailAttachmentsConfig {
    /** Also hand on the inline pictures of the html (logos, signatures). */
    includeInline?: boolean;
    /** Only files whose name matches one of these patterns, e.g. "*.pdf, druckdaten*" (`*` any text, `?` one character, case-insensitive). */
    namePattern?: string;
}

export interface IMailAttachmentsInputs {
    /** The mail: its hid or the populated record. */
    mail?: unknown;
}

export interface IMailAttachmentsOutputs extends Record<string, unknown> {
    files: IAppFileReference[];
    names: string[];
    count: number;
}

/** The slices of the app this node needs (mockable in specs). */
export interface IMailAttachmentsHost {
    node<TInputs, TOutputs extends Record<string, unknown>, TConfig>(
        configuration: IAppNodeConfiguration,
    ): HerpAppNode<TInputs, TOutputs, TConfig>;
    /** Parks a file for the core's Add-asset node to fetch. */
    file(data: Readable, options: { filename: string; contentType?: string }): Promise<IAppFileReference>;
}

const field = (name: string, fieldType: string, label: string, optional = false, extra: Partial<IField> = {}): IField => ({
    _hid: `workflowNodeField.${name}`,
    type: "field", bundle: BUNDLE, name, fieldType, label, optional, ...extra,
} as IField);

/** File names longer than this are not matched against a pattern (no file system keeps more). */
const MAX_NAME = 255;

/**
 * Whether a file name matches a pattern: `*` any text, `?` one character, case-insensitive. Compared
 * directly, not as a regular expression — at most pattern length × name length steps, so no pattern
 * a designer writes runs for minutes on a crafted file name.
 */
export function matchesPattern(pattern: string, name: string): boolean {
    const wanted = pattern.toLowerCase();
    const given = name.toLowerCase();
    let p = 0;
    let n = 0;
    let star = -1;
    let resume = 0;
    while (n < given.length) {
        if (p < wanted.length && (wanted[p] === "?" || wanted[p] === given[n])) {
            p++;
            n++;
        } else if (p < wanted.length && wanted[p] === "*") {
            star = p++;
            resume = n;
        } else if (star >= 0) {
            p = star + 1;
            n = ++resume;
        } else {
            return false;
        }
    }
    while (p < wanted.length && wanted[p] === "*") p++;
    return p === wanted.length;
}

/** Which attachments a node configuration asks for. */
export function attachmentFilter(config: IMailAttachmentsConfig | undefined): (info: IAttachmentInfo) => boolean {
    const patterns = (typeof config?.namePattern === "string" ? config.namePattern : "")
        .split(",").map((pattern) => pattern.trim()).filter((pattern) => pattern.length > 0);
    return (info) => (config?.includeInline === true || !info.inline)
        && (patterns.length === 0 || (info.filename.length <= MAX_NAME && patterns.some((pattern) => matchesPattern(pattern, info.filename))));
}

/**
 * Workflow node "mailAttachments". Synchronous like sendMail: a large mail is read whole from its
 * server, and the files are parked here until Add asset fetches them (15 minutes).
 */
export function registerMailAttachmentsNode(host: IMailAttachmentsHost, attachments: MailAttachments): HerpAppNode<IMailAttachmentsInputs, IMailAttachmentsOutputs, IMailAttachmentsConfig> {
    const node = host.node<IMailAttachmentsInputs, IMailAttachmentsOutputs, IMailAttachmentsConfig>({
        name: NODE_NAME,
        label: "Mail attachments",
        description: "Loads the attachments of a received mail from its mail server and hands them on as files, e.g. to Add asset",
        icon: "attach_file",
        timeout: 120_000,
        configuration: {
            includeInline: field("includeInline", "boolean", "Include inline pictures", true, {
                description: "Also hand on the pictures inside the html — logos and signatures, usually not wanted",
            }),
            namePattern: field("namePattern", "string", "File names", true, {
                description: "Only files whose name matches, e.g. \"*.pdf, druckdaten*\" — * any text, ? one character, case-insensitive",
            }),
        },
        inputs: {
            mail: field("mail", "unknown", "Mail", false, { description: "The mail: its hid or the record" }),
        },
        outputs: {
            files: field("files", "unknown", "Files", false, { description: "The attachments as files — the input of Add asset" }),
            names: field("names", "unknown", "File names"),
            count: field("count", "number", "Number of files"),
        },
    });

    node.onExecute(async (request) => {
        const mail = readParent(request.inputs.mail);
        if (!mail) throw new Error(`Node "${NODE_NAME}": a mail is required`);
        const pick = attachmentFilter(request.config);
        const taken = await attachments.take(mail, pick, async (info, content) => ({
            name: info.filename,
            file: await host.file(content, { filename: info.filename, contentType: info.contentType }),
        }), request.tenant);
        return { outputs: { files: taken.map((entry) => entry.file), names: taken.map((entry) => entry.name), count: taken.length } };
    });

    return node;
}
