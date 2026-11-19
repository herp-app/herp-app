import type { IField, IValues } from "herp-types";
import { Button } from "herp-ui";
import { useState } from "react";
import { Box, Chip } from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import ViewColumnOutlinedIcon from "@mui/icons-material/ViewColumnOutlined";
import T, { useT } from "../../../components/translation/Translation";
import { getHid } from "../../../utils/helper";
import EntityResourceOverviewCard from "../entities/EntityResourceOverviewCard";
import FieldEditHost from "../designer/_shared/field/FieldEditHost";
import AddFieldDialog from "../designer/_shared/field/AddFieldDialog";
import RemoveFieldDialog from "../designer/_shared/field/RemoveFieldDialog";

type FieldEntry = [string, IField | string];

/** The embedded field object when the parent populates `fields`, else undefined. */
function embeddedField(value: IField | string): IField | undefined {
    return typeof value === "object" ? value : undefined;
}

/**
 * Metadata-field manager for an AssetType — lists `assetType.fields` with add /
 * edit / delete, reusing the same field machinery as entities (FieldEditHost,
 * AddFieldDialog, RemoveFieldDialog against the `assetType` DesignerSave type).
 */
export default function AssetTypeFieldsOverview({ assetType, onChanged }: { assetType: IValues; onChanged: () => void }) {
    const t = useT();
    const [editingFieldHid, setEditingFieldHid] = useState<string | undefined>(undefined);
    const [adding, setAdding] = useState(false);
    const [removing, setRemoving] = useState<{ key: string; hid: string; label?: string } | undefined>(undefined);

    const assetTypeHid = getHid(assetType);
    const items = Object.entries((assetType.fields ?? {}) as Record<string, IField | string>) as FieldEntry[];

    return <>
        <EntityResourceOverviewCard<FieldEntry>
            title="Metadata fields"
            subheader="Custom fields captured on every asset of this type"
            icon={<ViewColumnOutlinedIcon />}
            items={items}
            emptyText="No metadata fields yet"
            getKey={([name]) => name}
            getPrimary={([name, value]) => {
                const field = embeddedField(value);
                return <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                    <span>{(field?.label ?? name) + (field && !field.optional ? "*" : "")}</span>
                    {field && <Chip size="small" label={t(field.fieldType)} variant="outlined" />}
                </Box>;
            }}
            getSecondary={([name]) => <><T>Data key:</T> {name}</>}
            onEditItem={([, value]) => setEditingFieldHid(getHid(value))}
            onDeleteItem={([name, value]) => setRemoving({ key: name, hid: getHid(value), label: embeddedField(value)?.label })}
            headerAction={
                <Button startIcon={<AddIcon />} onClick={() => setAdding(true)}><T>Add field</T></Button>
            }
        />
        <FieldEditHost
            fieldHid={editingFieldHid ?? ""}
            open={!!editingFieldHid}
            onClose={() => setEditingFieldHid(undefined)}
            onSaved={onChanged}
        />
        <AddFieldDialog
            parentType="assetType"
            parentHid={assetTypeHid}
            parentValues={assetType}
            open={adding}
            onClose={() => setAdding(false)}
            onAdded={onChanged}
        />
        <RemoveFieldDialog
            parentType="assetType"
            parentHid={assetTypeHid}
            parentValues={assetType}
            fieldKey={removing?.key ?? ""}
            fieldHid={removing?.hid ?? ""}
            fieldLabel={removing?.label}
            open={!!removing}
            onClose={() => setRemoving(undefined)}
            onRemoved={onChanged}
        />
    </>;
}
