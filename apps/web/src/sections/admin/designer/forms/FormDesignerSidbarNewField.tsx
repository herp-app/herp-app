import type { IFormDesignerFieldConfiguration } from "./FormDesignerContext";
import type { FieldTypes } from "../../fields/fieldsEmptyData";
import type { IField } from "herp-types";
import { useFormDesignerState } from "./FormDesignerContext";
import { useDrag } from "react-dnd";
import { Box, Card, CardContent } from "@mui/material";
import { capitalizeFirstLetter } from "../../../../utils/helper";
import getFieldDataEmpty from "../../fields/fieldsEmptyData";

export default function FormDesignerSidebarNewField() {
    const {fieldTypes} = useFormDesignerState();

    const listOfSupportedFields = [
        "string",
        "password",
        "serial",
        "boolean",
        "number",
        "block",
        "document",
        "multiple",
        "reference",
        "date"
    ]

    return  <Box>
        {fieldTypes.filter(type => listOfSupportedFields.includes(type.fieldType)).map(fieldType => (<NewFieldDraggable 
            fieldType={fieldType.fieldType} 
            key={fieldType.fieldType} 
        />))}
    </Box>
}



type NewFieldDraggableProps = {
    fieldType: FieldTypes;
}

function NewFieldDraggable(props: NewFieldDraggableProps) {
    const {fieldType} = props;
    const {formConfiguration} = useFormDesignerState();

    let configuration: IField = getFieldDataEmpty(fieldType, formConfiguration.bundle);

    const item: Omit<IFormDesignerFieldConfiguration, "region" | "component" | "layoutHid" | "parent"> = {
        id: configuration._hid.toString(),
        configuration,
        isNew: true,
    }

    const [, drag] = useDrag(
        () => ({
          type: "field",
          item,
          collect: (monitor) => ({
            opacity: !!monitor.isDragging() ? 0.2 : 1,
            dragging: !!monitor.isDragging(),
          })
        })
    );

    return <Card ref={drag} sx={{mb: 1,}}>
    <CardContent>
        {capitalizeFirstLetter(props.fieldType)}
    </CardContent>
</Card>

}