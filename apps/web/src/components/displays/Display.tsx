import type { ISchema, IValues, Layout2Field } from "herp-types";
import { DisplayProvider } from "./DisplayContext"
import DisplayFieldsLayer from "./DisplayFieldsLayer"

type Props = {
    schema: ISchema;
    layouts2?: Layout2Field;
    values?: IValues;
}

export default function Display(props: Props) {
    const { schema, layouts2, values } = props;
    if (!values) {
        return null;
    }

    return <DisplayProvider
            schema={schema}
            values={values}
            layouts2={layouts2}
        >
            <DisplayFieldsLayer schema={schema} values={values} layouts2={layouts2} />
        </DisplayProvider>
}
