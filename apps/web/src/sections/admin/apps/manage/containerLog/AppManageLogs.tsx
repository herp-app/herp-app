import type { IApp, IAppLogLine, ISchema, IValues } from "herp-types";
import { Alert, Button } from "herp-ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Card, CardContent, CardHeader, Typography } from "@mui/material";
import Form from "../../../../../components/forms/Form";
import { useT } from "../../../../../components/translation/Translation";
import Icon from "../../../../../ui/Icon";
import { getHid } from "../../../../../utils/helper";
import { serverErrorMessage } from "../../../../../utils/serverErrorMessage";
import { APP_LOG_TAILS, filterLogLines, logLineKeys } from "./appLogs";
import useAppLogs from "./useAppLogs";
import { APP_FORM_BUNDLE } from "../../shared/appFormBundle";

/**
 * @file The tab Container log on the page of an app. The page shows it only for an app the core
 * runs and a viewer who holds App logs (`_can.logs`). It shows the last lines of the container log
 * in a plain <pre>, one line per span, stderr lines in the error color. There is no virtualization,
 * the server sends 5000 lines at most. While a full read runs it says so, and it says the log is
 * empty only after a read landed. The controls (how many lines, live, a filter) are a <Form>
 * with a fixed schema. A new number of lines reads the log again, live asks every 3 seconds for
 * new lines, and the filter works in the browser. The view stays at the bottom while the viewer
 * has not scrolled up.
 */

/** The controls of the log, made with herp-cli hid. */
const CONTROLS_SCHEMA: ISchema = {
    tail: {
        _hid: "Field__enumeration.6af996f45027d69db53dfe52",
        type: "field",
        fieldType: "enumeration",
        bundle: APP_FORM_BUNDLE,
        name: "tail",
        label: "Lines",
        items: Object.fromEntries(APP_LOG_TAILS.map((tail) => [String(tail), String(tail)])),
    } as unknown as ISchema[string],
    live: {
        _hid: "Field__boolean.6af996f4aaaa7c353c8be40d",
        type: "field",
        fieldType: "boolean",
        bundle: APP_FORM_BUNDLE,
        name: "live",
        label: "Live (every 3 s)",
        optional: true,
    } as unknown as ISchema[string],
    filter: {
        _hid: "Field__string.6af996f405a80ec76fb47be3",
        type: "field",
        fieldType: "string",
        bundle: APP_FORM_BUNDLE,
        name: "filter",
        label: "Filter lines",
        optional: true,
    } as unknown as ISchema[string],
};

const CONTROLS_VALUES = { _hid: "", tail: String(APP_LOG_TAILS[0]), live: false, filter: "" } as unknown as IValues;

/** Closer than this to the bottom counts as at the bottom. */
const BOTTOM_SLACK = 50;

/** The local time of a log line. Docker writes nine digits after the second, a Date takes three. */
function formatLogTime(time: string): string {
    if (!time) {
        return "";
    }
    const date = new Date(`${time.slice(0, 23)}Z`);
    return Number.isNaN(date.getTime()) ? time : date.toLocaleString();
}

function LogLine({ entry }: { entry: IAppLogLine }) {
    return (
        <Typography component="span" display="block" variant="inherit" color={entry.stream === "stderr" ? "error" : "inherit"} data-stream={entry.stream}>
            {entry.time && <Typography component="span" variant="inherit" color="text.secondary">{formatLogTime(entry.time)} </Typography>}
            {entry.line}
        </Typography>
    );
}

export default function AppManageLogs({ app }: { app: IApp }) {
    const t = useT();
    const [tail, setTail] = useState<number>(APP_LOG_TAILS[0]);
    const [live, setLive] = useState(false);
    const [filter, setFilter] = useState("");
    const { lines, failure, loading, reload } = useAppLogs(getHid(app._hid), tail, live);
    const visible = useMemo(() => filterLogLines(lines, filter), [lines, filter]);
    const keys = useMemo(() => logLineKeys(visible), [visible]);

    const onControls = useCallback((values: IValues) => {
        const picked = Number(values.tail);
        setTail(Number.isFinite(picked) && picked > 0 ? picked : APP_LOG_TAILS[0]);
        setLive(values.live === true);
        setFilter(typeof values.filter === "string" ? values.filter : "");
    }, []);

    const viewRef = useRef<HTMLPreElement>(null);
    const stickToBottom = useRef(true);
    const onScroll = useCallback(() => {
        const view = viewRef.current;
        if (view) {
            stickToBottom.current = view.scrollHeight - view.scrollTop - view.clientHeight < BOTTOM_SLACK;
        }
    }, []);
    useEffect(() => {
        const view = viewRef.current;
        if (view && stickToBottom.current) {
            view.scrollTop = view.scrollHeight;
        }
    }, [visible]);

    return (
        <Card>
            <CardHeader
                title={t("Container log")}
                titleTypographyProps={{ variant: "h4", component: "h2" }}
                action={<Button startIcon={<Icon>refresh</Icon>} onClick={reload}>{t("Reload")}</Button>}
            />
            <CardContent>
                <Form
                    hid="appLogsControls"
                    name="appLogsControls"
                    schema={CONTROLS_SCHEMA}
                    values={CONTROLS_VALUES}
                    publishContext={false}
                    showSaveButton={false}
                    onChange={onControls}
                />
                {loading && <Typography color="text.secondary">{t("Loading…")}</Typography>}
                {failure !== undefined && <Alert severity="error">{serverErrorMessage(failure, t)}</Alert>}
                {!loading && failure === undefined && lines.length === 0 && <Typography color="text.secondary">{t("The log is empty.")}</Typography>}
                {lines.length > 0 && visible.length === 0 && <Typography color="text.secondary">{t("No line matches the filter.")}</Typography>}
                {visible.length > 0 && (
                    <Box
                        component="pre"
                        ref={viewRef}
                        onScroll={onScroll}
                        sx={{ m: 0, maxHeight: "60vh", overflow: "auto", fontFamily: "monospace", fontSize: "0.8125rem", whiteSpace: "pre-wrap", wordBreak: "break-all" }}
                    >
                        {visible.map((entry, index) => <LogLine key={keys[index]} entry={entry} />)}
                    </Box>
                )}
            </CardContent>
        </Card>
    );
}
