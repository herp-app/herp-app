import type { IFieldReference, IFieldsInputWidgetProps } from "herp-types";
import { useMemo } from "react";
import FieldReferenceUser from "../../../components/fields/inputWidgets/reference/FieldReferenceUser";
import { useFormInitialValues } from "../../../components/forms/formContext/FormContext";
import useConfiguration from "../../../utils/useConfiguration";
import { ownerFieldFor } from "./apiKeyOwner";

/**
 * @file The owner field of the api key form (an entity form override, see entityFormOverrides): a
 * user picker that an administrator may use on a new key to issue it for another user (a person or
 * a technical user, never an app's service user), and that is locked otherwise, as the owner is in
 * every form.
 */

interface IApiKeyIssueInfo {
    issueForOthers: boolean;
}

/** The users a key can be issued for: people and technical users, never an app's service user. */
const API_KEY_OWNER_TYPES: ReadonlyArray<string> = ["human", "technical"];

export default function ApiKeyOwnerField(props: IFieldsInputWidgetProps<string, IFieldReference>) {
    const { _hid: contentId } = useFormInitialValues();
    const isNew = !contentId;
    const { data } = useConfiguration<IApiKeyIssueInfo>(isNew ? "/users/api-keys/issue-info" : undefined);
    const issueForOthers = data?.issueForOthers === true;
    const field = useMemo(() => ownerFieldFor(props.field, { isNew, issueForOthers }), [props.field, isNew, issueForOthers]);
    return <FieldReferenceUser {...props} field={field} userTypes={API_KEY_OWNER_TYPES} />;
}
