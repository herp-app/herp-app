import type { ISchema, IValues, LayoutField } from "herp-types";
import { DisplayProvider } from "./DisplayContext"
import DisplayFieldsLayer from "./DisplayFieldsLayer"

type Props = {
    schema: ISchema;
    layouts?: LayoutField;
    values?: IValues;
}

export default function Display(props: Props) {
    const { schema, layouts, values } = props;
    if (!values) {
        return null;
    }

    return <DisplayProvider
            schema={schema}
            values={values}
            layouts={layouts}
        >
            <DisplayFieldsLayer schema={schema} values={values} layouts={layouts} />
        </DisplayProvider>
}
