import type { IDisplay, IEntity, ISchema, IValues } from "herp-types";
import { useEffect } from "react";
import { Alert, Box, IconButton, Tooltip } from "@mui/material";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { Modal } from "../../app/modal/Modal";
import { DataContextProvider, useDataContextClear, useDataContextSet } from "../../app/dataContext/DataContext";
import { HostContextPublisher } from "../../app/dataContext/HostContextPublisher";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import useConfiguration from "../../utils/useConfiguration";
import useContentById from "../../utils/useContentById";
import { getHid } from "../../utils/helper";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import Display from "../displays/Display";
import T, { useT } from "../translation/Translation";

type Props = {
    hid: string;
    onClose: () => void;
};

/** `Content__<bundle>__<entity>.<id>` → the entity endpoint; undefined for anything else. */
function entityPathOf(hid: string): string | undefined {
    const parts = String(hid).split(".")[0].split("__");
    return parts[0] === "Content" && parts.length >= 3 ? `/entities/${parts[1]}/${parts.slice(2).join("__")}` : undefined;
}

/**
 * A record in a modal over the current tab: its entity's default display with the record in the
 * data context, so widgets on that display (a calculation result's log tree, say) find the
 * record exactly as they do on the display page. A path-bar action opens the same record in a
 * new tab for a longer look.
 */
export default function RecordModal(props: Props) {
    const { hid, onClose } = props;
    const t = useT();
    const { goToContent } = useTabNavigate();
    const { data: entity } = useConfiguration<IEntity>(entityPathOf(hid));
    const displayHid = entity?.defaultDisplay ? getHid(entity.defaultDisplay) : undefined;
    const { data: display } = useConfiguration<IDisplay>(displayHid ? `/displays/${displayHid}` : undefined);
    const { data: values, error } = useContentById(hid);
    const label = entity ? t(entity.label) : "…";

    return (
        <Modal
            open
            label={label}
            size="xl"
            showApply={false}
            onClose={onClose}
            actions={
                <Tooltip title={<T>Open in a new tab</T>}>
                    <IconButton size="small" onClick={() => { onClose(); void goToContent(hid, { target: "newTab" }); }}><OpenInNewIcon fontSize="small" /></IconButton>
                </Tooltip>
            }
        >
            <Box sx={{ p: 2 }}>
                {error ? <Alert severity="warning" variant="outlined"><T>The record could not be loaded.</T></Alert> : null}
                {!error && entity && !displayHid && <Alert severity="info" variant="outlined"><T>This entity has no default display.</T></Alert>}
                {!error && (!entity || (displayHid && (!display || !values))) && <LoadingConfiguration />}
                {display && values && (
                    <DataContextProvider contextName={`record-modal-${hid}`} parent>
                        <RecordContextPublisher hid={hid} values={values} schema={display.entity.fields} />
                        <HostContextPublisher contextSchema={display.contextSchema} />
                        <Display
                            schema={display.entity.fields}
                            values={values}
                            layouts={display.layouts}
                            display={{ _hid: "", fieldDesign: display.defaultFieldDesign }}
                        />
                    </DataContextProvider>
                )}
            </Box>
        </Modal>
    );
}

/** What the display page publishes for its record: the id under `contentId`, the values under `contentValues`. */
function RecordContextPublisher({ hid, values, schema }: { hid: string; values: IValues; schema: ISchema }) {
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const [setContentValues] = useDataContextSet("contentValues");
    const clearContentId = useDataContextClear("contentId");
    const clearContentValues = useDataContextClear("contentValues");
    useEffect(() => {
        setContentId({ contentId: hid });
        setContentValues(values, schema);
        return () => {
            clearContentId();
            clearContentValues();
        };
    }, [hid, values, schema, setContentId, setContentValues, clearContentId, clearContentValues]);
    return null;
}
