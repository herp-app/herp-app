import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowNode, IWorkflowTaskFileIntake } from "herp-types";
import type Workflow from "../../Workflow.js";
import { WORKFLOW_NODE_TYPES, WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER } from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import { USER_TASK_INITIAL_CONFIG } from "./userTaskNode.js";
import {
    FILE_TASK_DEFAULT_SIZE_MB,
    fileTaskConfigFields,
    fileTaskInputFields,
    fileTaskOutputFields,
    fileTaskResumeOutcome,
    maxBytesSetting,
    maxFileSizeField,
    suspendForFileTask,
} from "./fileTaskNode.js";

/**
 * @file Node type `workflow/data/scanDocument`: asks a role or user (empty = the triggering user)
 * to scan paper pages and waits for the result — ONE PDF. It creates a FORM task without a form
 * that takes exactly one PDF (file intake) and carries the `documentScanner` presentation hint:
 * the phone opens its document scanner (edge detection, perspective correction) and builds the
 * PDF itself; every other client uploads a PDF. Like Capture photo, the file parks at the task and
 * is published on resume as a task file reference (`file`, `files`) for the Add asset node; it is
 * released once the job has ended. Custom buttons complete the task without a scan and fire their
 * own branch. Shared parts: fileTaskNode.ts.
 */

const NODE_LABEL = "Scan document node";

/** Creation-time preset (`initialConfig`); an absent value reads the same. */
const DEFAULTS = { maxFileSizeMb: FILE_TASK_DEFAULT_SIZE_MB } as const;

/** The file intake of a node config: exactly one PDF, required for the standard button. Throws a
 *  readable problem (without workflow context) for a size out of range. */
function scanIntake(config: Record<string, unknown>): IWorkflowTaskFileIntake {
    return { minFiles: 1, maxFiles: 1, maxBytes: maxBytesSetting(config), contentTypes: ["application/pdf"] };
}

/** Asks for one scanned document and waits for it; the submission is the PDF. */
export class ScanDocumentNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.scanDocument,
        group: "data",
        label: "Scan document",
        description: "Ask a user to scan paper pages into one PDF and wait for it",
        icon: "document_scanner",
    };

    public override readonly summary = ["{inputs.title}"];

    public override readonly initialConfig = { ...USER_TASK_INITIAL_CONFIG, ...DEFAULTS };

    public override readonly configurationSchema = {
        maxFileSizeMb: maxFileSizeField("Maximum size of the PDF (MB)"),
        ...fileTaskConfigFields("scan"),
    };

    public override readonly inputSchema = fileTaskInputFields();

    public override readonly outputSchema = fileTaskOutputFields({ files: "Scans", file: "Scan (PDF)", item: "Scan", count: "Number of scans" });

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        try {
            scanIntake((node.config ?? {}) as Record<string, unknown>);
        } catch (error) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}": ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    public async execute(args: INodeExecuteArgs): Promise<INodeOutcome> {
        if (args.resuming) { return fileTaskResumeOutcome(args.resumePayload); }
        let intake: IWorkflowTaskFileIntake;
        try {
            intake = scanIntake(args.config);
        } catch (error) {
            throw new Error(`${NODE_LABEL}: ${error instanceof Error ? error.message : String(error)}`);
        }
        return suspendForFileTask({
            ...args,
            nodeLabel: NODE_LABEL,
            intake,
            presentation: { renderer: WORKFLOW_TASK_DOCUMENT_SCANNER_RENDERER },
            icon: "document_scanner",
        });
    }
}
