import type { INodeExecuteArgs, INodeOutcome, INodeTypeMeta } from "../NodeType.js";
import type { IWorkflowNode, IWorkflowTaskCameraPresentation, IWorkflowTaskFileIntake } from "herp-types";
import type Workflow from "../../Workflow.js";
import {
    WORKFLOW_NODE_TYPES,
    WORKFLOW_TASK_CAMERA_DEFAULT_MAX_LONG_EDGE,
    WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE,
    WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE,
    WORKFLOW_TASK_CAMERA_RENDERER,
    WORKFLOW_TASK_FILE_MAX_COUNT,
} from "herp-types";
import { WorkflowNodeType } from "../NodeType.js";
import { field } from "./nodeFields.js";
import { USER_TASK_INITIAL_CONFIG } from "./userTaskNode.js";
import {
    FILE_TASK_DEFAULT_SIZE_MB,
    fileTaskConfigFields,
    fileTaskInputFields,
    fileTaskOutputFields,
    fileTaskResumeOutcome,
    integerSetting,
    maxBytesSetting,
    maxFileSizeField,
    suspendForFileTask,
} from "./fileTaskNode.js";

/**
 * @file Node type `workflow/data/capturePhoto`: asks a role or user (empty = the triggering user)
 * for one or more photos and waits for them. It creates a FORM task without a form that takes
 * image files (file intake) and carries a `camera` presentation hint: the phone opens its camera
 * (and, if allowed, the photo library), every other client shows a file picker. The photos park
 * at the task; on resume the node publishes them as task file references (`files`, `file`), which
 * the Add asset node turns into assets under the job's identity. The files are released once the
 * job has ended, so a workflow that keeps them stores them with Add asset. Custom buttons complete
 * the task without photos and fire their own branch. Shared parts: fileTaskNode.ts.
 */

const NODE_LABEL = "Capture photo node";

/** Image types a photo task takes; phones normalise everything else (e.g. HEIC) to JPEG. */
const PHOTO_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"];

/** Creation-time preset of the photo settings (`initialConfig`); absent values read the same. */
const DEFAULTS = {
    minFiles: 1,
    maxFiles: 10,
    maxFileSizeMb: FILE_TASK_DEFAULT_SIZE_MB,
    allowGallery: true,
    maxLongEdge: WORKFLOW_TASK_CAMERA_DEFAULT_MAX_LONG_EDGE,
} as const;

interface IPhotoSettings {
    intake: IWorkflowTaskFileIntake;
    presentation: IWorkflowTaskCameraPresentation;
}

/** The file intake and camera hint of a node config; throws a readable problem (without workflow
 *  context) for values out of range. */
function photoSettings(config: Record<string, unknown>): IPhotoSettings {
    const maxFiles = integerSetting(config, "maxFiles", DEFAULTS.maxFiles, 1, WORKFLOW_TASK_FILE_MAX_COUNT);
    const minFiles = integerSetting(config, "minFiles", DEFAULTS.minFiles, 0, WORKFLOW_TASK_FILE_MAX_COUNT);
    if (minFiles > maxFiles) { throw new Error(`minFiles (${minFiles}) must not exceed maxFiles (${maxFiles})`); }
    const maxLongEdge = integerSetting(config, "maxLongEdge", DEFAULTS.maxLongEdge, WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE, WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE);
    const rawGallery = config.allowGallery ?? DEFAULTS.allowGallery;
    if (typeof rawGallery !== "boolean") { throw new Error("allowGallery must be true or false"); }
    return {
        intake: { minFiles, maxFiles, maxBytes: maxBytesSetting(config), contentTypes: [...PHOTO_CONTENT_TYPES] },
        presentation: { renderer: WORKFLOW_TASK_CAMERA_RENDERER, options: { allowGallery: rawGallery, maxLongEdge } },
    };
}

/**
 * Asks for photos and waits for them. The task validates no values: its submission is the files,
 * and the server refuses the standard submit while fewer than `minFiles` photos are uploaded.
 */
export class CapturePhotoNode extends WorkflowNodeType {
    public readonly meta: INodeTypeMeta = {
        id: WORKFLOW_NODE_TYPES.capturePhoto,
        group: "data",
        label: "Capture photo",
        description: "Ask a user to take or pick photos and wait for them",
        icon: "photo_camera",
    };

    public override readonly summary = ["{inputs.title}"];

    public override readonly initialConfig = { ...USER_TASK_INITIAL_CONFIG, ...DEFAULTS };

    public override readonly configurationSchema = {
        minFiles: field("minFiles", "number", "Minimum photos", {
            optional: true,
            description: `Photos required before the standard button submits; 0 makes them optional (default ${DEFAULTS.minFiles})`,
        }),
        maxFiles: field("maxFiles", "number", "Maximum photos", {
            optional: true,
            description: `Most photos the task takes, 1 to ${WORKFLOW_TASK_FILE_MAX_COUNT} (default ${DEFAULTS.maxFiles})`,
        }),
        maxFileSizeMb: maxFileSizeField("Maximum size per photo (MB)"),
        allowGallery: field("allowGallery", "boolean", "Allow photos from the library", {
            optional: true,
            description: "Lets the user pick existing photos besides taking new ones",
        }),
        maxLongEdge: field("maxLongEdge", "number", "Longest edge (pixels)", {
            optional: true,
            description: `The phone scales photos down to this longest edge before uploading, ${WORKFLOW_TASK_CAMERA_MIN_LONG_EDGE} to `
                + `${WORKFLOW_TASK_CAMERA_MAX_LONG_EDGE} (default ${DEFAULTS.maxLongEdge})`,
        }),
        ...fileTaskConfigFields("photos"),
    };

    public override readonly inputSchema = fileTaskInputFields();

    public override readonly outputSchema = fileTaskOutputFields({ files: "Photos", file: "First photo", item: "Photo", count: "Number of photos" });

    public override validateConfig(node: IWorkflowNode, workflow: Workflow): void {
        try {
            photoSettings((node.config ?? {}) as Record<string, unknown>);
        } catch (error) {
            throw new Error(`Workflow "${workflow.name}": node "${node.id}": ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    public async execute(args: INodeExecuteArgs): Promise<INodeOutcome> {
        if (args.resuming) { return fileTaskResumeOutcome(args.resumePayload); }
        let settings: IPhotoSettings;
        try {
            settings = photoSettings(args.config);
        } catch (error) {
            throw new Error(`${NODE_LABEL}: ${error instanceof Error ? error.message : String(error)}`);
        }
        return suspendForFileTask({ ...args, nodeLabel: NODE_LABEL, ...settings, icon: "photo_camera" });
    }
}
