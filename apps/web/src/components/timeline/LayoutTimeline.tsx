import type { IComment, IDisplay, ISchema, ITimeline, ITimelineEntry, ITimelineSource, IValues, IVersion } from "herp-types";
import { useState } from "react";
import { Avatar, Box, Card, CardContent, Skeleton, Stack, Typography } from "@mui/material";
import Axios from "axios";
import Config from "../../Config";
import useConfiguration from "../../utils/useConfiguration";
import { getHid, isValidHid } from "../../utils/helper";
import generateTemporaryHid from "../../utils/generateTemporaryHid";
import { useFormInitialValues } from "../forms/formContext/hooks";
import Form from "../forms/Form";
import Display from "../displays/Display";
import { useTimeline } from "./useTimeline";
import { parseChanges, changeKind, changeValueToString } from "./fieldChanges";

/**
 * LayoutTimeline — renders the aggregated activity feed (versions + comments +
 * plug-in entries) for the open content document. Mirrors LayoutEmbedded:
 * config fetched by hid, parent document taken from form context.
 *
 * Plug-in entries render through their source's configured Display, so their
 * appearance is fully author-controlled (a dedicated Display per source).
 */
export default function LayoutTimeline({ configurationId }: { configurationId: string }) {
    const { _hid: parentRaw } = useFormInitialValues();
    const parentHid = getHid(parentRaw) || String(parentRaw ?? "");

    const { data: config } = useConfiguration<ITimeline>(
        isValidHid(configurationId) ? `/timelines/${configurationId}` : undefined,
    );
    const { data: feed, isLoading, refetch } = useTimeline(parentHid);

    // With a config, comments are explicit; without one, the feed defaults them on.
    const commentsEnabled = config ? config.sources?.comments === true : true;

    if (!isValidHid(parentHid)) return null;

    return (
        <Box sx={{ width: "100%" }}>
            {commentsEnabled && (
                <CommentInput parentHid={parentHid} onPosted={() => refetch()} />
            )}

            {isLoading && !feed && (
                <Stack spacing={1} sx={{ mt: 1 }}>
                    {[0, 1, 2].map((i) => <Skeleton key={i} variant="rectangular" height={48} />)}
                </Stack>
            )}

            <Stack spacing={1} sx={{ mt: 1 }}>
                {feed?.data.map((entry) => (
                    <TimelineEntry key={`${entry.source}:${entry.hid}`} entry={entry} config={config} />
                ))}
            </Stack>
        </Box>
    );
}


/** Dispatch a single entry to the right renderer by its source. */
function TimelineEntry({ entry, config }: { entry: ITimelineEntry; config?: ITimeline }) {
    if (entry.source === "version") return <VersionEntry version={entry.data as unknown as IVersion} ts={entry.ts} />;
    if (entry.source === "comment") return <CommentEntry comment={entry.data as unknown as IComment} ts={entry.ts} />;

    // Plug-in entry: render through the source's configured Display.
    const plugin = (config?.sources?.plugins ?? []).find((p) => getHid(p.entity) === entry.source);
    return <PluginEntry source={plugin} values={entry.data} ts={entry.ts} />;
}


function EntryShell({ ts, actor, children }: { ts: string; actor?: unknown; children: React.ReactNode }) {
    return (
        <Card variant="outlined">
            <CardContent sx={{ py: 1.5 }}>
                <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 0.5 }}>
                    <Avatar sx={{ width: 24, height: 24, fontSize: 12 }}>{" "}</Avatar>
                    {actor !== undefined && <UserName hid={getHid(actor) || String(actor ?? "")} />}
                    <Typography variant="caption" color="text.secondary">
                        {ts ? new Date(ts).toLocaleString() : ""}
                    </Typography>
                </Stack>
                {children}
            </CardContent>
        </Card>
    );
}


function VersionEntry({ version, ts }: { version: IVersion; ts: string }) {
    const changes = parseChanges(version);
    return (
        <EntryShell ts={ts} actor={version.createdBy}>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>{version.action}</Typography>
            {changes.map((change, i) => {
                const kind = changeKind(change);
                return (
                    <Typography key={i} variant="body2" color="text.secondary">
                        {kind === "set" && <>set <b>{change.path}</b> to {changeValueToString(change.after)}</>}
                        {kind === "cleared" && <>cleared <b>{change.path}</b></>}
                        {kind === "changed" && <>changed <b>{change.path}</b> from {changeValueToString(change.before)} to {changeValueToString(change.after)}</>}
                    </Typography>
                );
            })}
        </EntryShell>
    );
}


function CommentEntry({ comment, ts }: { comment: IComment; ts: string }) {
    return (
        <EntryShell ts={ts} actor={comment.createdBy}>
            <Typography variant="body2" sx={{ whiteSpace: "pre-wrap" }}>{comment.body}</Typography>
        </EntryShell>
    );
}


/** A plug-in entry rendered through its source's configured Display. */
function PluginEntry({ source, values, ts }: { source?: ITimelineSource; values: IValues; ts: string }) {
    const displayHid = source ? getHid(source.display) : "";
    const { data: displayDoc } = useConfiguration<IDisplay>(isValidHid(displayHid) ? `/displays/${displayHid}` : undefined);

    return (
        <EntryShell ts={ts} actor={(values as { createdBy?: unknown }).createdBy}>
            {source?.label && <Typography variant="body2" sx={{ fontWeight: 500 }}>{source.label}</Typography>}
            {displayDoc
                ? <Display schema={displayDoc.entity.fields as unknown as ISchema} values={values} layouts={displayDoc.layouts} />
                : <Skeleton variant="rectangular" height={32} />}
        </EntryShell>
    );
}


/** Resolve a user hid to a display name (react-query caches, so N entries by the same author share one fetch). */
function UserName({ hid }: { hid: string }) {
    const { data: user } = useConfiguration<IValues>(isValidHid(hid) ? `/content/system/users/${hid}` : undefined);
    const name = (user?.realName as string) || (user?.username as string) || hid;
    return <Typography variant="body2" sx={{ fontWeight: 500 }}>{name}</Typography>;
}


const COMMENT_FORM_HID = generateTemporaryHid("Form");
const COMMENT_FIELD_HID = generateTemporaryHid("Field__string");

/** Comment composer: a single-field <Form>; on submit POSTs and refreshes the feed. */
function CommentInput({ parentHid, onPosted }: { parentHid: string; onPosted: () => void }) {
    const [formKey, setFormKey] = useState(0); // remount to clear after submit

    const schema: ISchema = {
        body: {
            _hid: COMMENT_FIELD_HID,
            type: "field",
            fieldType: "string",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "body",
            label: "Add a comment",
        } as unknown as ISchema[string],
    };

    return (
        <Form
            key={formKey}
            hid={COMMENT_FORM_HID}
            name="timelineComment"
            schema={schema}
            values={{ _hid: "", body: "" } as IValues}
            onSubmit={async (values: IValues) => {
                const body = String((values as { body?: unknown }).body ?? "").trim();
                if (!body) return;
                await Axios.post(`${Config.backend_uri}/comments/${parentHid}`, { body });
                setFormKey((k) => k + 1);
                onPosted();
            }}
        />
    );
}
