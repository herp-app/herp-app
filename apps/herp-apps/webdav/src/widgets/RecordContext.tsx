import type { ReactNode } from "react";
import { useConfiguration } from "herp-widget";
import { mountNodeAt, mountNodeKindOf, type MountPath } from "../mounts/mountTree.js";
import type { IMountChild } from "../types.js";
import { entityPathOf, itemFieldsOf, targetEntityOf, type FieldMap } from "./fieldChoices.js";

/**
 * @file The record above a node of the folder editor: walks from the top down to the node's parent
 * and asks the api for the fields of each entity on the way, so a reference leads to the fields of
 * the entity it points to and an embedded items level to the fields of its item. One component per
 * level, so each level asks with one hook. Outside a record (in a plain folder) there are no fields.
 */

/** The fields of the record above a node; undefined outside a record or while they are not known. */
export interface IRecordContext {
    fields?: FieldMap;
}

/** The fields of an entity as the api hands them out, populated. Undefined while not named or loaded. */
export function useEntityFields(entity: IMountChild["entity"] | undefined): FieldMap | undefined {
    const { data } = useConfiguration<{ fields?: FieldMap }>(entityPathOf(entity), { retry: false, refetchOnWindowFocus: false });
    return data?.fields;
}

function EntityStep({ entity, children }: { entity: IMountChild["entity"] | undefined; children: (fields: FieldMap | undefined) => ReactNode }) {
    return <>{children(useEntityFields(entity))}</>;
}

interface IStepProps {
    mounts: ReadonlyArray<IMountChild>;
    path: MountPath;
    depth: number;
    fields: FieldMap | undefined;
    render: (context: IRecordContext) => ReactNode;
}

/** One ancestor: what it makes of the fields above it, then the next ancestor. */
function Step({ mounts, path, depth, fields, render }: IStepProps) {
    if (depth >= path.length - 1) {
        return <>{render({ fields })}</>;
    }
    const next = (nextFields: FieldMap | undefined) => <Step mounts={mounts} path={path} depth={depth + 1} fields={nextFields} render={render} />;
    const ancestor = mountNodeAt(mounts, path.slice(0, depth + 1));
    if (!ancestor) {
        return next(undefined);
    }
    switch (mountNodeKindOf(ancestor)) {
        case "entity":
            return <EntityStep entity={ancestor.entity}>{next}</EntityStep>;
        case "reference":
            return <EntityStep entity={targetEntityOf(fields?.[ancestor.reference ?? ""])}>{next}</EntityStep>;
        case "items":
            return next(itemFieldsOf(fields?.[ancestor.items ?? ""]));
        case "loop":
            return next(fields);
        default:
            return next(undefined);
    }
}

/** Renders `children` with the record above the node at `path`. */
export function RecordContext({ mounts, path, children }: { mounts: ReadonlyArray<IMountChild>; path: MountPath; children: (context: IRecordContext) => ReactNode }) {
    return <Step mounts={mounts} path={path} depth={0} fields={undefined} render={children} />;
}
