import type { IAppManifestSidecar, IValues } from "herp-types";
import type { Ref } from "react";
import type { FormActionRef } from "../../../../components/forms/FormAction";
import { useCallback, useMemo } from "react";
import Form from "../../../../components/forms/Form";
import generateTemporaryHid from "../../../../utils/generateTemporaryHid";
import { sidecarChoiceFromForm, sidecarChoiceSchema, sidecarChoiceValues } from "./appSidecars";

/**
 * @file The form for the choice of optional sidecars: one switch per optional sidecar, built from
 * the sidecars of the manifest. The install wizard step and the dialog on the app page both use it.
 * The host submits it through `actionRef` and gets the choice as `{ <name>: true | false }`.
 */

const SIDECAR_CHOICE_FORM_HID = generateTemporaryHid("Form");

export default function AppSidecarChoiceForm({ sidecars, choice, actionRef, onChoice }: {
    sidecars: ReadonlyArray<IAppManifestSidecar> | undefined;
    /** The stored choice. Without one each switch starts at the default of the manifest. */
    choice?: Record<string, boolean>;
    actionRef: Ref<FormActionRef>;
    onChoice: (choice: Record<string, boolean>) => Promise<void> | void;
}) {
    // Built once per list of sidecars, not per render, so the form keeps what was switched.
    const schema = useMemo(() => sidecarChoiceSchema(sidecars), [sidecars]);
    const values = useMemo(() => sidecarChoiceValues(sidecars, choice), [sidecars, choice]);

    const submit = useCallback(
        async (submitted: IValues) => {
            await onChoice(sidecarChoiceFromForm(sidecars, submitted as Record<string, unknown>));
        },
        [sidecars, onChoice],
    );

    return (
        <Form
            hid={SIDECAR_CHOICE_FORM_HID}
            name="appSidecarChoice"
            schema={schema}
            publishContext={false}
            values={values}
            actionRef={actionRef}
            showSaveButton={false}
            onSubmit={submit}
        />
    );
}
