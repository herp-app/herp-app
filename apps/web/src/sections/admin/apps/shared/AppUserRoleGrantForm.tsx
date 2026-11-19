import type { IValues } from "herp-types";
import type { Ref } from "react";
import type { FormActionRef } from "../../../../components/forms/FormAction";
import { useCallback, useMemo } from "react";
import Form from "../../../../components/forms/Form";
import { useT } from "../../../../components/translation/Translation";
import generateTemporaryHid from "../../../../utils/generateTemporaryHid";
import { userRoleGrantFromForm, userRoleGrantSchema, userRoleGrantValues } from "./appUserRoleGrant";

/**
 * @file The form with the one switch of the install review: whether every user gets the
 * permissions the app asks for the default user role. The install wizard submits it through
 * `actionRef` when the operator runs the installation and gets the answer as true or false.
 */

const USER_ROLE_GRANT_FORM_HID = generateTemporaryHid("Form");

export default function AppUserRoleGrantForm({ grant, actionRef, onChoice }: {
    /** Where the switch starts. */
    grant: boolean;
    actionRef: Ref<FormActionRef>;
    onChoice: (grant: boolean) => Promise<void> | void;
}) {
    const t = useT();
    // Built once, not per render, so the form keeps what was switched.
    const schema = useMemo(() => userRoleGrantSchema(
        t("Give every user these permissions"),
        t("Switched off, nobody but administrators can work with the content of the app until you grant it in the roles."),
    ), [t]);
    const values = useMemo(() => userRoleGrantValues(grant), [grant]);

    const submit = useCallback(
        async (submitted: IValues) => {
            await onChoice(userRoleGrantFromForm(submitted as Record<string, unknown>));
        },
        [onChoice],
    );

    return (
        <Form
            hid={USER_ROLE_GRANT_FORM_HID}
            name="appUserRoleGrant"
            schema={schema}
            publishContext={false}
            values={values}
            actionRef={actionRef}
            showSaveButton={false}
            onSubmit={submit}
        />
    );
}
