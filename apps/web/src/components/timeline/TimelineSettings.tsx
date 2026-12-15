import type { ISchema, IValues } from "herp-types";
import type { TimelineOrder } from "../../app/IUiState";
import { useMemo, useState } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { Icon, IconButton, Popover, Tooltip } from "herp-ui";
import { timelineOrderAtom, setTimelineOrderAtom } from "../../app/AppContext";
import generateTemporaryHid from "../../utils/generateTemporaryHid";
import Form from "../forms/Form";
import { useT } from "../translation/Translation";
import styles from "./TimelineSettings.module.css";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const SETTINGS_FORM_HID = generateTemporaryHid("Form");
const ORDER_FIELD_HID = generateTemporaryHid("Field__enumeration");

/**
 * @file The timeline's display settings on herp-ui: the cog button in its top-right corner opens a
 * Popover with the settings form. The reading order applies to every timeline (one app setting,
 * persisted with the rest of the UI state), so the same record reads the same way everywhere.
 */
export default function TimelineSettings() {
    const t = useT();
    const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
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
                <IconButton
                    size="small"
                    aria-label={t("Timeline settings")}
                    aria-haspopup="dialog"
                    aria-expanded={anchorEl !== null}
                    onClick={(event) => setAnchorEl(event.currentTarget)}
                >
                    <Icon name="settings" size="md" />
                </IconButton>
            </Tooltip>
            <Popover
                open={anchorEl !== null}
                anchorEl={anchorEl}
                onClose={() => setAnchorEl(null)}
                placement="bottom-end"
                aria-label={t("Timeline settings")}
                className={styles.panel}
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
