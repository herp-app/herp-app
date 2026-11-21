import FormCollaborationResolver, { type ICollaborationHost } from "../../../resolvers/FormCollaborationResolver.js";
import BundleService from "../../bundles/BundleService.js";
import EntityService from "../../entities/EntityService.js";
import PermissionError from "../../permissions/PermissionError.js";
import PermissionService from "../../permissions/PermissionService.js";
import WorkflowTaskService, { WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY } from "./WorkflowTaskService.js";
import { contentTypeOf, isHidOfType } from "herp-types";

/**
 * @file The collaboration host of workflow task forms. The room id is the task hid, so all
 * assignees of a task share one room.
 */

/** A workflow task room has the task hid as its id. This is the type of that hid. */
const ROOM_TYPE = contentTypeOf(WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY);

/**
 * Collaboration host of the workflow task fill-in forms: the collaboration
 * id IS the task hid — the same for every assignee, so the whole role
 * shares ONE room. Assignee-ship is the gate (mirrors WorkflowTaskResolver);
 * the room is scoped to the workflowTasks entity. Registered at boot — the
 * FormCollaborationResolver itself knows nothing about workflows.
 */
const workflowTaskCollaborationHost: ICollaborationHost = {
    matches: (collaborationId) => isHidOfType(collaborationId, ROOM_TYPE),
    authorize: async (collaborationId, user) => {
        const task = await WorkflowTaskService.getInstance().getById(collaborationId);
        const isAssignee = task !== undefined
            && user.roles.map((role) => String(role)).includes(String(task.assigneeRole));
        if (!task || !isAssignee) {
            throw new PermissionError(PermissionService.getInstance().createPermission({
                label: "Not an assignee of this workflow task", type: "allow", schema: "WorkflowTask", actions: ["read"],
            }));
        }
        const bundle = BundleService.getInstance().getBundleByName(WORKFLOW_TASK_BUNDLE);
        const entity = EntityService.getInstance().getEntityByName(WORKFLOW_TASK_BUNDLE, WORKFLOW_TASK_ENTITY);
        if (!entity) { throw new Error("Workflow task entity is not registered"); }
        return { bundle: bundle._hid, entity: entity._hid };
    },
};

/** Boot hook (idempotent — the resolver dedupes per host instance). */
export function registerWorkflowTaskCollaborationHost(): void {
    FormCollaborationResolver.getInstance().registerCollaborationHost(workflowTaskCollaborationHost);
}
