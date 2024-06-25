import React, { useMemo } from "react"
import { useDataContextSet } from "../../app/dataContext/DataContext"
import { HerpId, IValues } from "../../app/IApp"
import defaultValuesFromSchema from "../../utils/defaultValuesFromSchema"
import { ISchema } from "../fields/ISchema"
import { LayoutField } from "../layout/ILayout"
import { useUserState } from "../user/UserContext"
import FormCollaborationEditors from "./collaboration/FormCollaborationEditors"
import FieldsLayer from "./fieldsLayer/FieldsLayer"
import FormAction, { FormActionChange, FormActionRef, FormActionSubmit } from "./FormAction"
import { FormProvider } from "./formContext/FormContext"
import FormWindowCloseHandler, { FormCloseRef } from "./formHelper/FormWindowCloseHandler"
import { IFormOverrides, IFormState } from "./IForm"
import { untrackDeep } from "../../utils/helper"

type Props = {
    schema: ISchema;
    name: string;
    hid: HerpId;
    layouts?: LayoutField;
    values?: IValues;
    onSubmit?: FormActionSubmit;
    onChange?: FormActionChange;
    actionRef?: React.Ref<FormActionRef>;
    closeRef?: React.Ref<FormCloseRef>;
    collaborationId?: string;
    formCollaborationEditorsWrapper?: (props: {children: React.ReactElement}) => React.ReactElement;
    configuration?: Partial<IFormState["formConfiguration"]>;
    overrides?: IFormOverrides;
    contextKey?: string;
    allowDataInput?: boolean;
}

const FormCollaborationEditorsDefaultWrapper = (props: {children: React.ReactElement}) => <>{props.children}</>;

export default function Form(props: Props) {
    const { schema, name, hid, layouts, values, onSubmit, onChange, actionRef, closeRef, collaborationId, formCollaborationEditorsWrapper, configuration, overrides, contextKey} = props;
    const {user} = useUserState();
    const FormCollaborationEditorsWrapper = formCollaborationEditorsWrapper ? formCollaborationEditorsWrapper : FormCollaborationEditorsDefaultWrapper; // memo function to stop remounting on each rerender!
    const [setContext ]= useDataContextSet(contextKey ? contextKey : "formValues");

    const initialValues = useMemo(() => {
        const initials = values && Object.keys(values).filter(key => key !== "_hid").length > 0 ? values : defaultValuesFromSchema(schema);
        setTimeout(() => {
            setContext(initials, schema);
        }, 100);
        return initials;
    }, [values, schema, setContext]);

    return <FormProvider
        name={name}
        hid={hid}
        layouts={layouts}
        schema={schema}
        values={initialValues}
        user={untrackDeep(user)}
        collaborationId={collaborationId}
        formConfiguration={configuration}
    >
        <FormWindowCloseHandler ref={closeRef} />
        {collaborationId && <FormCollaborationEditorsWrapper>
            <FormCollaborationEditors collaborationId={collaborationId}  formId={hid} />
        </FormCollaborationEditorsWrapper>}
        <FieldsLayer schema={schema} overrides={overrides} />
        <FormAction ref={actionRef} onSubmit={onSubmit} onChange={onChange} contextKey={contextKey} />
    </FormProvider>
}