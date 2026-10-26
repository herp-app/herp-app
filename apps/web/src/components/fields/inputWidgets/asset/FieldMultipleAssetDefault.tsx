import type { IAssetType, IField, IFieldAsset, IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget, IValues } from "herp-types";
import { useCallback, useRef, useState } from "react";
import {
    Box, FormHelperText, IconButton, LinearProgress, Tooltip, Typography,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import UploadFileOutlinedIcon from "@mui/icons-material/UploadFileOutlined";
import LinkIcon from "@mui/icons-material/Link";
import { useFormActions } from "../../../forms/formContext/FormContext";
import FieldEditedUsersDefaultWrapper from "../../../forms/fieldsLayer/FieldEditedUsersDefault";
import OutlinedFieldset from "../../../forms/fieldsLayer/OutlinedFieldset";
import T, { useT } from "../../../translation/Translation";
import useConfiguration from "../../../../utils/useConfiguration";
import { getHid, isOfType } from "../../../../utils/helper";
import AssetThumb from "../../../assets/AssetThumb";
import AssetBrowserModal from "../../../assets/AssetBrowserModal";
import AssetViewer from "../../../assets/AssetViewer";
import { tileSizePx, uploadAsset } from "../../../assets/assetUtils";
import { isFieldInputDisabled } from "../../FieldUtils";

/**
 * @file Default input widget of a multiple field of assets: the files as previews plus an upload
 * drop-zone that appends the created Assets.
 */

/** The items definition rides on the multiple field — embedded IFieldAsset. */
function itemsAssetType(field: IFieldMultiple): string {
    const items = field.items;
    if (items && typeof items === "object" && isOfType<IFieldAsset>(items as IField, "fieldType", "asset")) {
        return getHid((items as IFieldAsset).assetType);
    }
    return "";
}

/**
 * Combined input widget for `FieldMultiple` with `items: asset` — the
 * standard "many files" shape. Multi-file drop-zone / picker uploading into
 * the items' AssetType; every finished upload is appended to the list via
 * the multiple form actions, removal drops by index.
 */
function FieldMultipleAssetDefault(props: IFieldsInputWidgetProps<Array<string | IValues>, IFieldMultiple, IFieldWidget>) {
    const { value, field, error, errorShow, schemaPath, onFocus, editedUsers, widget, formConfiguration } = props;
    // A read-only list shows its files, which still open; uploading, linking and removing go.
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const t = useT();
    const path = props.path ? props.path : [];
    const formActions = useFormActions();
    const inputRef = useRef<HTMLInputElement>(null);
    const [uploads, setUploads] = useState<Record<string, number>>({});
    const [uploadError, setUploadError] = useState<string | undefined>(undefined);
    const [viewer, setViewer] = useState<string | IValues | undefined>(undefined);
    const [pickerOpen, setPickerOpen] = useState(false);

    const assetTypeHid = itemsAssetType(field);
    const { data: assetType } = useConfiguration<IAssetType>(assetTypeHid ? `/asset-types/${assetTypeHid}` : undefined);
    const accept = assetType?.allowed?.extensions?.length
        ? assetType.allowed.extensions.map((extension) => `.${extension}`).join(",")
        : undefined;

    const fieldValue: Array<string | IValues> = (value === undefined || value === null) ? [] : value;
    const size = tileSizePx(widget?.configuration?.size as string | undefined);

    const handleFiles = useCallback(async (files: FileList | File[]) => {
        setUploadError(undefined);
        for (const file of Array.from(files)) {
            setUploads((current) => ({ ...current, [file.name]: 0 }));
            try {
                const created = await uploadAsset({
                    file,
                    assetType: assetTypeHid,
                    onProgress: (percent) => setUploads((current) => ({ ...current, [file.name]: percent })),
                });
                const hid = getHid(created);
                if (hid) {
                    formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value: hid });
                }
            } catch (uploadFailure: any) {
                setUploadError(uploadFailure?.response?.data?.message ?? uploadFailure?.message ?? "Upload failed");
            } finally {
                setUploads((current) => {
                    const { [file.name]: _finished, ...rest } = current;
                    return rest;
                });
            }
        }
    }, [assetTypeHid, formActions, schemaPath, path]);

    const removeElement = useCallback((index: number) => {
        formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, index.toString()] });
    }, [formActions, schemaPath, path]);

    const active = Object.entries(uploads);

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <OutlinedFieldset id={getHid(field._hid)} error={!!(errorShow && (error || uploadError))} required={!field.optional} label={<T>{field.label}</T>}>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 0.5 }} onFocus={onFocus}>
                {fieldValue.map((item, index) => (
                    <Box key={`${getHid(item)}-${index}`} sx={{ position: "relative" }}>
                        <AssetThumb asset={item} size={size} onClick={() => setViewer(item)} />
                        {/* Top-left — the top-right corner belongs to the file-type flag. */}
                        {!disabled && <IconButton
                            size="small"
                            aria-label={t("Remove file")}
                            onClick={() => removeElement(index)}
                            sx={{ position: "absolute", top: -8, left: -8, backgroundColor: "background.paper", boxShadow: 1, zIndex: 1 }}
                        >
                            <CloseIcon fontSize="inherit" />
                        </IconButton>}
                    </Box>
                ))}

                {!disabled && <>
                <Box
                    onClick={() => inputRef.current?.click()}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                        event.preventDefault();
                        if (event.dataTransfer.files?.length) void handleFiles(event.dataTransfer.files);
                    }}
                    sx={{
                        width: size,
                        height: size,
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        justifyContent: "center",
                        border: "1px dashed",
                        borderColor: "divider",
                        borderRadius: 1,
                        cursor: "pointer",
                        color: "text.secondary",
                        "&:hover": { borderColor: "primary.main", color: "primary.main" },
                    }}
                >
                    <UploadFileOutlinedIcon />
                    <Typography variant="caption"><T>Upload</T></Typography>
                </Box>
                <Tooltip title={t("Link existing assets")}>
                    <Box
                        onClick={() => setPickerOpen(true)}
                        sx={{
                            width: size,
                            height: size,
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            justifyContent: "center",
                            border: "1px dashed",
                            borderColor: "divider",
                            borderRadius: 1,
                            cursor: "pointer",
                            color: "text.secondary",
                            "&:hover": { borderColor: "primary.main", color: "primary.main" },
                        }}
                    >
                        <LinkIcon />
                        <Typography variant="caption"><T>Link</T></Typography>
                    </Box>
                </Tooltip>
                </>}
            </Box>

            {active.length > 0 && (
                <Box sx={{ mt: 1, display: "flex", flexDirection: "column", gap: 0.5 }}>
                    {active.map(([name, percent]) => (
                        <Box key={name}>
                            <Typography variant="caption">{name}</Typography>
                            <LinearProgress variant="determinate" value={percent} />
                        </Box>
                    ))}
                </Box>
            )}

            {field.description && <FormHelperText error={false}><T>{field.description}</T></FormHelperText>}
            {accept && <FormHelperText error={false}>{t("Allowed")}: {accept}</FormHelperText>}
            {uploadError && <FormHelperText>{t(uploadError)}</FormHelperText>}
            {errorShow && error && <FormHelperText>{t(error)}</FormHelperText>}

            <input
                ref={inputRef}
                type="file"
                hidden
                multiple
                accept={accept}
                onChange={(event) => {
                    if (event.target.files?.length) void handleFiles(event.target.files);
                    event.target.value = "";
                }}
            />

            {pickerOpen && (
                <AssetBrowserModal
                    open={pickerOpen}
                    assetTypes={assetTypeHid ? [assetTypeHid] : undefined}
                    multiple
                    onApply={(hids) => {
                        const existing = fieldValue.map((item) => getHid(item));
                        for (const hid of hids.filter((entry) => !existing.includes(entry))) {
                            formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value: hid });
                        }
                    }}
                    onClose={() => setPickerOpen(false)}
                />
            )}
            {viewer && (
                <AssetViewer asset={viewer} open={!!viewer} onClose={() => setViewer(undefined)} />
            )}
        </OutlinedFieldset>
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldMultipleAssetDefault;
