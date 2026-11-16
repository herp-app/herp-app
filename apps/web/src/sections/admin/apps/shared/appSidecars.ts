import type { IAppManifestSidecar, IAppSidecarContainer, ISchema, IValues } from "herp-types";
import { localFieldHid } from "../../../../utils/localFieldHid";
import { APP_FORM_BUNDLE } from "./appFormBundle";

/**
 * @file Pure helpers for the choice of optional sidecars. The install wizard step and the dialog on
 * the app page show the same form: one switch per optional sidecar. A required sidecar always runs
 * and gets no switch. A switch starts at the stored choice, or else at the default of the manifest.
 * The lifecycle card also names the sidecar containers that run on this host, names an optional
 * sidecar that did not start apart from them (by its status `failed`, or by a missing container),
 * and sees when the stored choice waits for the next redeploy. A sidecar that did not start was
 * tried, so it does not count as a waiting choice.
 */

/** The sidecars the operator can switch on or off. */
export const optionalSidecars = (sidecars: ReadonlyArray<IAppManifestSidecar> | undefined): Array<IAppManifestSidecar> =>
    (sidecars ?? []).filter((sidecar) => sidecar.required === false);

/** Whether a sidecar runs: a required one always, an optional one by choice or else by its default. */
export const sidecarRuns = (sidecar: IAppManifestSidecar, choice?: Record<string, boolean>): boolean =>
    sidecar.required !== false || (choice?.[sidecar.name] ?? sidecar.enabledByDefault === true);

/**
 * The form schema: one boolean field per optional sidecar, keyed by its name. The hids are seeded
 * by the name, so the form keeps its fields when the schema is built again.
 */
export function sidecarChoiceSchema(sidecars: ReadonlyArray<IAppManifestSidecar> | undefined): ISchema {
    const schema: ISchema = {};
    for (const sidecar of optionalSidecars(sidecars)) {
        schema[sidecar.name] = {
            _hid: localFieldHid("boolean", `appSidecar:${sidecar.name}`),
            type: "field",
            fieldType: "boolean",
            bundle: APP_FORM_BUNDLE,
            name: sidecar.name,
            label: sidecar.label,
            // Off is an answer too. The switch never has to be filled in.
            optional: true,
            ...(sidecar.description ? { description: sidecar.description } : {}),
        } as unknown as ISchema[string];
    }
    return schema;
}

/** The start values of the form: the stored choice, or else the default of each optional sidecar. */
export function sidecarChoiceValues(sidecars: ReadonlyArray<IAppManifestSidecar> | undefined, choice?: Record<string, boolean>): IValues {
    return {
        _hid: "",
        ...Object.fromEntries(optionalSidecars(sidecars).map((sidecar) => [sidecar.name, sidecarRuns(sidecar, choice)])),
    } as unknown as IValues;
}

/** The form answer as the api takes it: `{ <name>: true | false }` for each optional sidecar. */
export function sidecarChoiceFromForm(sidecars: ReadonlyArray<IAppManifestSidecar> | undefined, submitted: Record<string, unknown>): Record<string, boolean> {
    return Object.fromEntries(optionalSidecars(sidecars).map((sidecar) => [sidecar.name, submitted[sidecar.name] === true]));
}

/** The label of a sidecar container, or its name when the record has no sidecar for it. */
const labelOf = (sidecars: ReadonlyArray<IAppManifestSidecar> | undefined, container: IAppSidecarContainer): string =>
    sidecars?.find((sidecar) => sidecar.name === container.name)?.label ?? container.name;

/** The status the api writes for an optional sidecar that did not start. */
const FAILED_STATUS = "failed";

/**
 * Whether an entry of the record is an optional sidecar that did not start. At a deploy it gets no
 * container. At a start or restart it keeps its container, so the next start tries it again.
 */
const didNotStart = (container: IAppSidecarContainer): boolean =>
    !container.containerId || container.containerStatus === FAILED_STATUS;

/**
 * The labels of the sidecar containers on this host, from the record. They follow the app: when it
 * is stopped, they are stopped too. A sidecar that did not start is not here.
 */
export function runningSidecarLabels(
    sidecars: ReadonlyArray<IAppManifestSidecar> | undefined,
    containers: ReadonlyArray<IAppSidecarContainer> | undefined,
): Array<string> {
    return (containers ?? []).filter((container) => !didNotStart(container)).map((container) => labelOf(sidecars, container));
}

/** Whether the stored choice names other sidecars than the containers that run, so a redeploy has still to apply it. */
export function sidecarChoicePending(
    sidecars: ReadonlyArray<IAppManifestSidecar> | undefined,
    choice: Record<string, boolean> | undefined,
    containers: ReadonlyArray<IAppSidecarContainer> | undefined,
): boolean {
    const chosen = new Set((sidecars ?? []).filter((sidecar) => sidecarRuns(sidecar, choice)).map((sidecar) => sidecar.name));
    const running = new Set((containers ?? []).map((container) => container.name));
    return chosen.size !== running.size || [...chosen].some((name) => !running.has(name));
}

/**
 * The labels of the optional sidecars that did not start at the last deploy, start or restart. The
 * record keeps them with the status `failed`, and the reason is in the system log.
 */
export function failedSidecarLabels(
    sidecars: ReadonlyArray<IAppManifestSidecar> | undefined,
    containers: ReadonlyArray<IAppSidecarContainer> | undefined,
): Array<string> {
    return (containers ?? []).filter(didNotStart).map((container) => labelOf(sidecars, container));
}
