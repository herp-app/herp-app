import Axios from "axios";
import Config from "../../Config";

/**
 * Best-effort REST helpers for server-backed notifications. All are
 * fire-and-forget: a failed dismiss/mark-read must never break the UI — the
 * socket re-syncs the authoritative state.
 */

/** Soft-delete (dismiss) a notification — clears it for the whole role. */
export function dismissServerNotification(serverId: string): void {
    Axios.delete(`${Config.backend_uri}/notifications/${serverId}`).catch(() => { /* best-effort */ });
}

/** Mark a notification read. */
export function markServerNotificationRead(serverId: string): void {
    Axios.patch(`${Config.backend_uri}/notifications/${serverId}/read`, { read: true }).catch(() => { /* best-effort */ });
}
