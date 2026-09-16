import type { ISchema, IValues } from "herp-types";
import type { TimelineOrder } from "../../app/IUiState";
import { useMemo, useRef, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { IconButton, Popover, Tooltip } from "@mui/material";
import SettingsOutlined from "@mui/icons-material/SettingsOutlined";
import { timelineOrderAtom, setTimelineOrderAtom } from "../../app/AppContext";
import generateTemporaryHid from "../../utils/generateTemporaryHid";
import Form from "../forms/Form";
import { useT } from "../translation/Translation";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const SETTINGS_FORM_HID = generateTemporaryHid("Form");
const ORDER_FIELD_HID = generateTemporaryHid("Field__enumeration");

/**
 * The timeline's display settings, opened by the cog in its top-right corner. The
 * reading order applies to every timeline (one app setting, persisted with the
 * rest of the UI state), so the same record reads the same way everywhere.
 */
export default function TimelineSettings() {
    const t = useT();
    const anchor = useRef<HTMLButtonElement>(null);
    const [open, setOpen] = useState(false);
    const order = useAtomValue(timelineOrderAtom);
    const setOrder = useSetAtom(setTimelineOrderAtom);

    const schema = useMemo<ISchema>(() => ({
        order: {
            _hid: ORDER_FIELD_HID,
            type: "field", fieldType: "enumeration", bundle: BUNDLE,
            name: "order", label: "Order",
            items: {
                "oldest-first": "Oldest first",
                "newest-first": "Newest first",
            },
        } as unknown as ISchema[string],
    }), []);

    return (
        <>
            <Tooltip title={t("Timeline settings")}>
                <IconButton ref={anchor} size="small" onClick={() => setOpen(true)} aria-label={t("Timeline settings")}>
                    <SettingsOutlined fontSize="small" />
                </IconButton>
            </Tooltip>
            <Popover
                open={open}
                anchorEl={anchor.current}
                onClose={() => setOpen(false)}
                anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
                transformOrigin={{ vertical: "top", horizontal: "right" }}
                slotProps={{ paper: { sx: { p: 2, minWidth: 220 } } }}
            >
                <Form
                    hid={SETTINGS_FORM_HID}
                    name="timelineSettings"
                    schema={schema}
                    // A setting applies as it is picked — no Save step.
                    showSaveButton={false}
                    // Local settings form: its values must not shadow the host
                    // record's `contentValues` in the surrounding data context
                    // (see CommentInput).
                    publishContext={false}
                    values={{ _hid: "", order } as IValues}
                    onChange={(values: IValues) => {
                        const next = String((values as { order?: unknown }).order ?? "");
                        if (next === "oldest-first" || next === "newest-first") setOrder(next as TimelineOrder);
                    }}
                />
            </Popover>
        </>
    );
}
