import type { ISchema } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { getUntrackedObject } from 'react-tracked';
import Form from '../../../../components/forms/Form';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import useConfiguration from '../../../../utils/useConfiguration';
import { useFormDesigner2Dispatch, useFormDesigner2State } from './FormDesigner2Context';

type Props = {
    actionRef?: React.RefObject<FormActionRef>;
    onSaved?: () => void;
};

export default function FormDesigner2SidebarFormEdit({ actionRef, onSaved }: Props) {
    const { formConfiguration } = useFormDesigner2State();
    const dispatch = useFormDesigner2Dispatch();
    const { data: schemaLoaded } = useConfiguration<{ schema: ISchema }>('/forms/schema');

    const form = getUntrackedObject(formConfiguration);
    if (!schemaLoaded) {
        return <LoadingConfiguration />;
    }

    let schema = { ...schemaLoaded.schema };
    delete schema._hid;
    delete schema.type;
    delete schema.layouts;
    delete schema.layouts2;
    delete schema.entity;
    delete schema.bundle;

    return (
        <Form
            hid="formConfigurationEdit"
            values={form ? form : formConfiguration}
            key="formConfigurationEdit"
            name="formConfigurationEdit"
            schema={schema}
            actionRef={actionRef}
            onSubmit={async (values) => {
                dispatch({
                    type: 'FORM_CONFIGURATION_SET',
                    formConfiguration: values,
                });
                onSaved?.();
            }}
        />
    );
}
