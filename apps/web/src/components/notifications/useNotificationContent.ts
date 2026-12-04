import type { INotificationInstance, IUser, IValues } from "herp-types";
import React from "react";
import { useSetAtom } from "jotai";
import formatRelative from "date-fns/formatRelative";
import { resolve as resolveExpressions } from "herp-expressions";
import { closeNotificationAtom, hideNotificationAtom, markReadAtom, removeNotificationAtom } from "./NotificationContext";
import { dismissServerNotification, markServerNotificationRead } from "./notificationsApi";
import { useT } from "../translation/Translation";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { getLabel } from "../../utils/helper";
import useContentById from "../../utils/useContentById";
import { timelineHighlightAtom, timelineHighlightRecordAtom } from "../timeline/timelineHighlight";

/**
 * @file What a notification shows and does, shared by the toast (NotificationMessage) and the rows of
 * the app bar inbox: unread state, the title's author / content variables, the message excerpt, the
 * relative date, and the actions close, delete, hide, mark read and open the source content.
 */

/** Max length of the comment/body excerpt shown in a notification. */
const MESSAGE_EXCERPT_LENGTH = 130;

export default function useNotificationContent(notification: INotificationInstance) {
    const t = useT();
    const { id, message, actions, closed, date, serverId, source, author, read } = notification;
    // Unread = backend hasn't marked it read (server-backed) / still active (local).
    const unread = serverId ? !read : !closed;
    const closeNotification = useSetAtom(closeNotificationAtom);
    const hideNotification = useSetAtom(hideNotificationAtom);
    const removeNotification = useSetAtom(removeNotificationAtom);
    const markRead = useSetAtom(markReadAtom);
    const setTimelineHighlight = useSetAtom(timelineHighlightAtom);
    const setTimelineHighlightRecord = useSetAtom(timelineHighlightRecordAtom);
    const { goToContent } = useTabNavigate();

    // Resolve the trigger user and the source content so the header can read
    // "… from: <username> in <content label>". Queries are disabled when the
    // ref is absent and cached, so non-mention notifications cost nothing.
    const { data: authorUser } = useContentById<IUser>(author);
    const { data: sourceContent } = useContentById<IValues>(source?.contentId);

    // Stable header template; the dynamic parts are T variables so the
    // translation key never changes (no missing-key churn).
    const titleReplace = React.useMemo(() => ({
        "$author$": authorUser?.realName || authorUser?.username || author || "",
        "$content$": (sourceContent && getLabel(sourceContent)) || source?.contentId || "",
    }), [authorUser, author, sourceContent, source]);

    // Resolve any herp-expressions in the body (e.g. {{mention(hid;name)}} → @name)
    // and trim it to a short excerpt. User content, so it is rendered verbatim
    // (not run through the translation lookup).
    const excerpt = React.useMemo(() => {
        let text = message;
        try { text = String(resolveExpressions(message, {})); } catch { /* keep raw */ }
        text = text.trim();
        return text.length > MESSAGE_EXCERPT_LENGTH
            ? `${text.slice(0, MESSAGE_EXCERPT_LENGTH)}…`
            : text;
    }, [message]);

    // hide and closes the notification — for server-backed ones this also
    // dismisses them on the server (soft delete → cleared for the whole role).
    const close = React.useCallback(() => {
        if (serverId) dismissServerNotification(serverId);
        closeNotification(id);
    }, [serverId, closeNotification, id]);

    // Removes the notification from the stack entirely (not just moving it to
    // history) and soft-deletes it server-side.
    const deleteSelf = React.useCallback(() => {
        if (serverId) dismissServerNotification(serverId);
        removeNotification(id);
    }, [serverId, removeNotification, id]);

    // only hides the notification when actions are available
    const hide = React.useCallback(() => {
        if (actions) {
            hideNotification(id);
            return;
        }
        closeNotification(id);
    }, [actions, closeNotification, hideNotification, id]);

    // Mark read locally and (for server-backed) on the server.
    const markReadNow = React.useCallback(() => {
        if (!unread) return;
        if (serverId) markServerNotificationRead(serverId);
        markRead(id);
    }, [unread, serverId, id, markRead]);

    // Whether the notification deep-links somewhere (has a source content).
    const hasSource = !!source?.contentId;

    // Mark read (server-backed), open the source content in its canonical view
    // (menu-less — the entity's default menu/display is resolved), then hide.
    const openSource = React.useCallback(() => {
        markReadNow();
        if (source?.contentId) {
            // Flag the target entry (e.g. the comment) so the timeline scrolls
            // to and flashes it once it renders, and its record, so that record's
            // sidebar rail opens on the timeline (else there is nothing to scroll to).
            if (source.elementId) {
                setTimelineHighlightRecord(source.contentId);
                setTimelineHighlight(source.elementId);
            }
            goToContent(source.contentId);
        }
        hide();
    }, [markReadNow, source, goToContent, hide, setTimelineHighlight, setTimelineHighlightRecord]);

    const minutes = Math.round((Date.now() - date.getTime()) / 1000 / 60);
    const dateLabel = minutes > 59
        ? formatRelative(date, new Date())
        : minutes <= 1 ? t("just now") : t("$minutes$ minutes ago", { "$minutes$": minutes });

    return { unread, titleReplace, excerpt, dateLabel, hasSource, close, deleteSelf, hide, markReadNow, openSource };
}
