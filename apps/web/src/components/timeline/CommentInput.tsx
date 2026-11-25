import type { ISchema, IValues } from "herp-types";
import { useRef, useState } from "react";
import { Button, Text } from "herp-ui";
import Axios from "axios";
import Config from "../../Config";
import generateTemporaryHid from "../../utils/generateTemporaryHid";
import Form from "../forms/Form";
import type { FormActionRef } from "../forms/FormAction";
import { useT } from "../translation/Translation";
import styles from "./CommentInput.module.css";

// Markdown input widget type — gives the comment composer the herp-expressions
// pill picker (links, field references, …).
const MARKDOWN_INPUT_WIDGET_TYPE = "FieldWidgetType.61e53d8783cb2a7fa58547c1";
const COMMENT_WIDGET_HID = generateTemporaryHid("FieldWidget");
const COMMENT_FORM_HID = generateTemporaryHid("Form");
const COMMENT_FIELD_HID = generateTemporaryHid("Field__string");

/**
 * @file The timeline's comment composer: a single markdown field <Form> in the compact editor (no
 * label; always the full markdown editor with its toolbar; @-mentions), under it the hint
 * "Markdown · @ to mention" and the "Comment" button (designer, 2026-11-19). The editor does not
 * change with the focus, so the button stays where it is while it is pressed. On submit it POSTs
 * and refreshes.
 */
export default function CommentInput({ parentHid, onPosted }: { parentHid: string; onPosted: () => void }) {
    const t = useT();
    const [formKey, setFormKey] = useState(0); // remount to clear after submit
    const actionRef = useRef<FormActionRef>(null);

    const schema: ISchema = {
        body: {
            _hid: COMMENT_FIELD_HID,
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "body",
            label: "Add a comment",
            // Enable @-mentions in the comment composer (off everywhere else).
            // `store` keeps the raw {{mention(...)}} template for the backend scan
            // + @username rendering.
            expressions: { mode: "store", allowed: ["mention"] },
            defaultInputWidget: {
                _hid: COMMENT_WIDGET_HID,
                type: "fieldWidget",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                name: "commentMarkdown",
                forField: COMMENT_FIELD_HID,
                widgetType: MARKDOWN_INPUT_WIDGET_TYPE,
                configuration: { compact: true, placeholder: "Write a comment…" },
            },
        } as unknown as ISchema[string],
    };

    return (
        <div className={styles.root}>
            <Form
                key={formKey}
                hid={COMMENT_FORM_HID}
                name="timelineComment"
                schema={schema}
                // Local composer — do NOT publish its (empty) `formValues` into the
                // surrounding data context. Doing so shadows the host record's
                // `contentValues`, which layout visibility conditions read via the
                // `formValues ?? contentValues` fallback — and since this form lives
                // inside the timeline, a condition gating the timeline's container
                // would flip on every mount, looping mount→hide→unmount→show forever.
                publishContext={false}
                showSaveButton={false}
                actionRef={actionRef}
                values={{ _hid: "", body: "" } as IValues}
                onSubmit={async (values: IValues) => {
                    const body = String((values as { body?: unknown }).body ?? "").trim();
                    if (!body) return;
                    await Axios.post(`${Config.backend_uri}/comments/${parentHid}`, { body });
                    setFormKey((k) => k + 1);
                    onPosted();
                }}
            />
            <div className={styles.footer}>
                <Text variant="caption" color="muted" component="span">{t("Markdown · @ to mention")}</Text>
                <Button variant="contained" size="small" onClick={() => actionRef.current?.saved()}>{t("Post comment")}</Button>
            </div>
        </div>
    );
}
