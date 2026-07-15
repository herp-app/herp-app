import net from "node:net";
import { IStorage } from "../types";

/** Best-effort TCP reachability probe. Resolves false on any connect error/timeout. */
function tcpReachable(host: string, port: number, timeoutMs = 5000): Promise<boolean> {
    return new Promise((resolve) => {
        const socket = new net.Socket();
        const done = (result: boolean) => {
            socket.destroy();
            resolve(result);
        };
        socket.setTimeout(timeoutMs);
        socket.once("connect", () => done(true));
        socket.once("timeout", () => done(false));
        socket.once("error", () => done(false));
        socket.connect(port, host);
    });
}

/**
 * Decide whether a swappable storage target is currently reachable. Replaces
 * the old, platform-specific `ping` output parsing with a direct TCP connect
 * to the storage endpoint. Returns true when reachability cannot be determined
 * (no usable host), leaving the decision to the backup itself.
 */
export async function isStorageReachable(storage: IStorage): Promise<boolean> {
    const smb = storage.storageType.smb;
    if (smb?.host) {
        return tcpReachable(smb.host, 445);
    }

    const s3 = storage.storageType.s3;
    if (s3?.endpoint) {
        try {
            const url = new URL(s3.endpoint.includes("://") ? s3.endpoint : `https://${s3.endpoint}`);
            const port = url.port ? Number(url.port) : url.protocol === "http:" ? 80 : 443;
            return tcpReachable(url.hostname, port);
        } catch {
            return true;
        }
    }

    return true;
}
