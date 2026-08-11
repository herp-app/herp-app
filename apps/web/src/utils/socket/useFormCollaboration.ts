import type { IValues, FormFieldStates, ISyncDocumentPresent } from "herp-types";
import type { IUser } from "herp-types";
import { useStore } from "jotai";
import { useFormActions, useFormOnChange, useFormId } from "../../components/forms/formContext/FormContext";
import { useFormComputeBarrier } from "../../components/forms/formContext/FormComputeBarrier";
import { collectAllFields } from "../../components/forms/formContext/internalHelpers";
import { collaboratorsAtom } from "../../components/forms/formContext/atoms";
import { useSharedDocument } from "../useSharedDocument";
import { useCallback, useEffect, useRef } from "react";
import useSocketConnection from "./useSocketConnection";
import { useSharedDocumentVersionPublisher } from "../sharedDocumentVersionContext";


/**
 * Matches the backend IFormCollaborationData shape.
 */
export interface IFormCollaborationDocument {
    _hid?: string;
    renderedFields: FormFieldStates;
    collaborators: Array<{
        user: IUser;
        lastSeen?: Date;
    }>;
    initialContent?: IValues;
}


export default function useFormCollaboration(
    params: {
        formId: string,
        collaborationId: string,
        initialContent?: IFormCollaborationDocument
    }
): {
    document: IFormCollaborationDocument;
    presence: ISyncDocumentPresent[];
    setValues: (values: Partial<IValues>) => void;
} {
    const {collaborationId, initialContent} = params;
    const formActions = useFormActions();
    const [, emit] = useSocketConnection("/formCollaboration/" + collaborationId);

    const { document, updateDocument, presence, getVersion } = useSharedDocument<IFormCollaborationDocument>({
        namespace: "/formCollaboration/" + collaborationId,
        defaultDocument: initialContent,
        presence: true,
        // The form atoms are the local source of truth. Only apply the document
        // subscription for REMOTE changes; echoing our own optimistic snapshot
        // back through setRenderedFields clobbers newer local values (e.g. the
        // derived machine-name field, which is never focused so the focus guard
        // does not protect it).
        suppressLocalEcho: true,
    });

    // Publish the version getter so other parts of the form tree (e.g. LayoutEmbedded)
    // can attach a causality token to outgoing messages tied to this collaboration.
    useSharedDocumentVersionPublisher(getVersion);

    useEffect(() => {
        if (document && document.renderedFields && document.collaborators) {
            formActions.setRenderedFields(document.renderedFields, document.collaborators);
        }
    }, [document, formActions]);

    // Barrier-gated flush: a local change is not shipped until every field that
    // registered pending compute work (e.g. a derived machine-name) has settled,
    // so one consistent patch goes out instead of a stale intermediate one. The
    // state is read FRESH from the store at flush time (jotai atoms update
    // synchronously) — a snapshot captured at change time still holds the
    // pre-derivation value and would ship an inconsistent patch.
    const barrier = useFormComputeBarrier();
    const store = useStore();
    // The atoms are keyed by the form's internal instance id (useFormId), NOT the
    // HerpId in params.formId — read fresh state under the same key the actions use.
    const formId = useFormId();
    const needsFlushRef = useRef(false);

    const tryFlush = useCallback(() => {
        if (!needsFlushRef.current || !formId) return;
        if (!barrier.isEmpty()) return;
        needsFlushRef.current = false;
        const renderedFields = collectAllFields(store.get, formId);
        const collaborators = store.get(collaboratorsAtom)[formId] ?? [];
        updateDocument((doc) => {
            doc.renderedFields = renderedFields;
            doc.collaborators = collaborators;
        });
    }, [barrier, updateDocument, store, formId]);

    // Re-attempt the flush whenever the barrier drains to empty.
    useEffect(() => barrier.subscribe(tryFlush), [barrier, tryFlush]);

    useFormOnChange(() => {
        needsFlushRef.current = true;
        tryFlush();
    });

    useEffect(() => {
        formActions.setPresence(presence);
    }, [presence, formActions]);

    const setValues = useCallback((values: Partial<IValues>) => {
        emit("set-values", values);
    }, [emit]);

    return { document, presence, setValues };
}
