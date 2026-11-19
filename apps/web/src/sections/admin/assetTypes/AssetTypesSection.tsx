import type { IFilter, ISchema, IValues, IView } from "herp-types";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton } from "herp-ui";
import { useEffect, useState } from "react";
import { Tooltip, Typography } from "@mui/material";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import Axios from "axios";
import Section from "../../../ui/section/Section";
import SectionHeader from "../../../ui/section/SectionHeader";
import SectionContent from "../../../ui/section/SectionContent";
import { ViewProvider } from "../../../components/views/ViewContext";
import View from "../../../components/views/View";
import type { ViewColumnComponent, ViewColumnComponentProps } from "../../../components/views/table/viewColumnComponents";
import { getTableViewConfigFromSchema } from "../../../components/views/ViewUtils";
import useConfiguration from "../../../utils/useConfiguration";
import { getAdminMenu } from "../adminMenuItems";
import { getHid } from "../../../utils/helper";
import T, { useT } from "../../../components/translation/Translation";
import { useSystemLogMessage } from "../../../components/systemLogMessages/SystemLogMessagesContext";
import { clientMessage } from "../../../components/systemLogMessages/utils";
import Config from "../../../Config";

/** Trailing delete cell — config types have no menu-driven delete row action,
 *  so this rides the generic ViewTable columnComponents mechanism (like the
 *  apps health lamp) and calls the AssetType DELETE endpoint. */
function AssetTypeDeleteAction({ hid, onDeleted }: { hid: string; onDeleted: () => void }) {
    const t = useT();
    const { addMessage } = useSystemLogMessage();
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);

    const remove = async () => {
        setBusy(true);
        try {
            await Axios.delete(`${Config.backend_uri}/asset-types/${hid}`);
            addMessage(clientMessage({ title: t("Asset type"), message: t("Deleted asset type"), variant: "success" }));
            setConfirm(false);
            onDeleted();
        } catch (error) {
            const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
            addMessage(clientMessage({ title: t("Asset type"), message: message ?? t("Delete failed"), variant: "error" }));
        } finally {
            setBusy(false);
        }
    };

    return <>
        <Tooltip title={t("Delete")}>
            <IconButton size="small" color="error" onClick={(event) => { event.stopPropagation(); setConfirm(true); }}>
                <DeleteOutlineIcon fontSize="small" />
            </IconButton>
        </Tooltip>
        <Dialog role="alertdialog" open={confirm} onClose={() => setConfirm(false)}>
            <DialogTitle><T>Delete asset type</T></DialogTitle>
            <DialogContent>
                <Typography variant="body2">
                    {t("Delete this asset type? Existing assets keep their files but lose their type validation.")}
                </Typography>
            </DialogContent>
            <DialogActions>
                <Button onClick={() => setConfirm(false)}>{t("Cancel")}</Button>
                <Button color="error" variant="contained" disabled={busy} onClick={() => { void remove(); }}>{t("Delete")}</Button>
            </DialogActions>
        </Dialog>
    </>;
}

/**
 * Admin section for AssetType configurations. AssetType is a config BaseCollection
 * (not content), so — like Bundles / Entities / Apps — the generic View +
 * Form machinery is driven off the resolver's schema endpoint and the config
 * REST endpoints (list/create/update/delete), no bespoke table/form.
 */
export default function AssetTypesSection() {
    const [configuration, setConfiguration] = useState<IView>();
    const [listVersion, setListVersion] = useState(0);
    const { data: schema } = useConfiguration<{ schema: ISchema; filterSchema: IFilter }>("/asset-types/schema");

    useEffect(() => {
        if (!schema) return;
        const columnsByName: Array<string> = ["label", "name", "description"];
        const newConfig = getTableViewConfigFromSchema("assetType", schema.schema, { columnsByName });
        newConfig.filterSchema = { ...schema.filterSchema };
        newConfig.actions = [getAdminMenu("assetTypeAdd")];
        newConfig.viewType.table.rowActions = [getAdminMenu("assetTypeEdit")];
        setConfiguration(newConfig);
    }, [schema]);

    const columnComponents: ViewColumnComponent[] = [
        {
            id: "delete",
            header: "",
            position: "end",
            component: ({ row }: ViewColumnComponentProps) => (
                <AssetTypeDeleteAction hid={getHid(row)} onDeleted={() => setListVersion((version) => version + 1)} />
            ),
        },
    ];

    return <Section>
        <SectionHeader title="Asset Types" subtitle="Define file categories: allowed files, viewer, versioning and metadata." />
        <SectionContent>
            {configuration && <ViewProvider
                key={listVersion}
                configuration={configuration}
                requestPath={`asset-types`}
            >
                <View view={configuration} columnComponents={columnComponents} />
            </ViewProvider>}
        </SectionContent>
    </Section>;
}
