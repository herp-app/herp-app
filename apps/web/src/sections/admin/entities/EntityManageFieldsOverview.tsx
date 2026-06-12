import type { IEntity, IField } from "herp-types";
import { Box, Button, Chip } from "@mui/material";
import ViewColumnOutlinedIcon from "@mui/icons-material/ViewColumnOutlined";
import { useState } from "react";
import T, { useT } from "../../../components/translation/Translation";
import EntityResourceOverviewCard from "./EntityResourceOverviewCard";

type Props = {
    entity: IEntity;
}

type FieldEntry = [string, IField];

/** Per-entity Fields card. Fields live on `entity.fields` (no separate fetch)
 *  and are edited through the form designer. The field type is shown inline as
 *  a chip (like the Views card); extra metadata appears under "Show Details". */
export default function EntityManageFieldsOverview({ entity }: Props) {
    const t = useT();
    const [showDetails, setShowDetails] = useState(false);
    const items = Object.entries(entity.fields) as FieldEntry[];

    return <EntityResourceOverviewCard<FieldEntry>
        title="Fields"
        subheader="Fields can be added via a form"
        icon={<ViewColumnOutlinedIcon />}
        items={items}
        emptyText="No fields were created yet"
        getKey={([name]) => name}
        getPrimary={([, field]) => (
            <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <span>{field.label + (field.optional ? "" : "*")}</span>
                <Chip size="small" label={t(field.fieldType)} variant="outlined" />
            </Box>
        )}
        getSecondary={([name, field]) => showDetails ? <>
            <T>Data key:</T> {name}
            {field.unique ? <> · <T>Unique</T></> : ""}
            {field.defaultInputWidget ? <> · <T>Default Input Widget:</T> {(field.defaultInputWidget as { label?: string })?.label}</> : ""}
        </> : undefined}
        editMenu="formDesigner"
        getEditItem={([, field]) => field}
        headerAction={
            <Button onClick={() => setShowDetails((s) => !s)}>
                {showDetails ? <T>Hide Details</T> : <T>Show Details</T>}
            </Button>
        }
    />;
}
