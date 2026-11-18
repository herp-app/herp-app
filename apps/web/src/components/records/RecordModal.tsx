import type { IDisplay, IEntity } from "herp-types";
import { parseContentHid } from "herp-types";
import { Alert, Box, IconButton, Tooltip } from "@mui/material";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { Modal } from "../../app/modal/Modal";
import { DataContextProvider } from "../../app/dataContext/DataContext";
import { HostContextPublisher } from "../../app/dataContext/HostContextPublisher";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import useConfiguration from "../../utils/useConfiguration";
import useContentById from "../../utils/useContentById";
import { QUIET_FORBIDDEN } from "../../utils/quietStatuses";
import { getHid } from "../../utils/helper";
import LoadingConfiguration from "../../ui/loadingIndicators/LoadingConfiguration";
import Display from "../displays/Display";
import RecordContextPublisher from "./RecordContextPublisher";
import T, { useT } from "../translation/Translation";

/**
 * @file Modal that shows one record with its entity's default display, publishing the record into
 * its own DataContext through RecordContextPublisher.
 */

type Props = {
    hid: string;
    onClose: () => void;
};

/** `Content__<bundle>__<entity>.<id>` → the entity endpoint; undefined for anything else. */
function entityPathOf(hid: string): string | undefined {
    const ref = parseContentHid(String(hid));
    return ref ? `/entities/${ref.bundle}/${ref.entity}` : undefined;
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
    // The entity read is quiet on 403: the record read beside it reports the missing right.
    const { data: entity, error: entityError } = useConfiguration<IEntity>(entityPathOf(hid), QUIET_FORBIDDEN);
    const displayHid = entity?.defaultDisplay ? getHid(entity.defaultDisplay) : undefined;
    const { data: display } = useConfiguration<IDisplay>(displayHid ? `/displays/${displayHid}` : undefined);
    const { data: values, error: valuesError } = useContentById(hid);
    const error = valuesError ?? entityError;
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
                            defaultFieldDesign={display.defaultFieldDesign}
                            defaultLabelPlacement={display.defaultLabelPlacement}
                        />
                    </DataContextProvider>
                )}
            </Box>
        </Modal>
    );
}
