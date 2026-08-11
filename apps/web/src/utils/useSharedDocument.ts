import type { IPatchServer, ISyncDocumentPresent } from "herp-types";
import { useRef, useLayoutEffect, useCallback, useSyncExternalStore} from "react";
import * as jsonPatch from "fast-json-patch";
import useSocketConnection from "./socket/useSocketConnection";
import SHA256 from "crypto-js/sha256";
import encHex from "crypto-js/enc-hex";
import { stableStringify } from "herp-types/utils";

export type UseSharedDocumentOptions<T> = {
  namespace?: string;
  defaultDocument?: T;
  onPatch?: (patch: jsonPatch.Operation[]) => void;
  presence?: boolean,
  /** false: no socket is connected at all (hooks-conformant alternative to
   *  conditionally calling the hook) — the document stays at its last/default
   *  value. Default true. */
  enabled?: boolean,
  /** true: a local update() does NOT notify subscribers. Use when the caller
   *  owns the source of truth locally (e.g. form atoms) and only needs the
   *  document subscription to deliver REMOTE changes — this breaks the
   *  local-echo feedback loop where a stale own snapshot is applied back over a
   *  newer local value. Default false (local updates notify). */
  suppressLocalEcho?: boolean,
};

/** One unacknowledged local patch, in send order. */
type PendingPatch = {
  id: string;
  fromVersion: number;
  toVersion: number;
  operations: jsonPatch.Operation[];
  ts: number;
};

// Liveness backstop: if the head of the queue never gets acknowledged (a
// silently-rejected patch, a dropped sync-2, a lossy reconnect) force a full
// resync rather than let the queue grow without bound. Generous, because the
// primary recovery is the server's own nack-on-reject; this only catches the
// cases the server cannot signal.
const PENDING_MAX = 64;
const PENDING_STALE_MS = 10000;

const hashState = (document: unknown): string => (SHA256(stableStringify(document)).toString(encHex));

const applyOps = <T,>(doc: T, ops: jsonPatch.Operation[]): T =>
  jsonPatch.applyPatch(structuredClone(doc), ops).newDocument as T;

const flatten = (pending: PendingPatch[]): jsonPatch.Operation[] =>
  pending.flatMap(p => p.operations);

const nowMs = (): number => Date.now();

/** Globally unique per patch — a user's browser tabs share one server-side
 *  userDoc and receive each other's echoes, so a per-client sequence would
 *  collide. */
const genId = (): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
};

export function useSharedDocument<T extends object>(
  options: UseSharedDocumentOptions<T> = {}
) {
  const { namespace = "/", defaultDocument, enabled = true, suppressLocalEcho = false } = options;
  // A disabled hook passes null — useSocketConnection then neither creates
  // nor connects any socket (especially not the root "/" one).
  const [socket, emit] = useSocketConnection(enabled ? namespace : null, {disconnectOnUnmount: true});

  // Reconciler state (refs, managed outside React):
  //   _ack       — last server-acknowledged document
  //   _ackVersion — its version
  //   _pending   — FIFO of unacknowledged local patches
  //   _view      — apply(_ack, all pending) — what document/onChange expose
  const ackRef = useRef<T>(defaultDocument as T);
  const ackVersionRef = useRef(0);
  const pendingRef = useRef<PendingPatch[]>([]);
  const viewRef = useRef<T>(defaultDocument as T);
  // Guards against sync-1 storms: one forced resync in flight until the server
  // answers with document-init / sync-2.
  const resyncRequestedRef = useRef(false);

  const presenceRef = useRef<ISyncDocumentPresent[]>([]);

  // Subscribers for useSyncExternalStore
  const subscribers = useRef(new Set<() => void>());

  const subscribe = useCallback((callback: () => void) => {
    subscribers.current.add(callback);
    return () => {
      subscribers.current.delete(callback);
    };
  }, []);

  const getSnapshot = useCallback(() => {
    return viewRef.current;
  }, []);

  // Update subscribers when document changes
  const notifySubscribers = useCallback(() => {
    subscribers.current.forEach((cb) => cb());
  }, []);


  // Subscribers for useSyncExternalStore
  const subscribersPresence = useRef(new Set<() => void>());

  const subscribePresence = useCallback((callback: () => void) => {
    subscribersPresence.current.add(callback);
    return () => {
      subscribersPresence.current.delete(callback);
    };
  }, []);

  const getSnapshotPresence = useCallback(() => {
    return presenceRef.current;
  }, []);

  // Update subscribers when document changes
  const notifySubscribersPresence = useCallback(() => {
    subscribersPresence.current.forEach((cb) => cb());
  }, []);

  // Forced recovery: an unconditional resync. The "" sentinel never equals the
  // server's real state hash, so sync-2 is guaranteed with no protocol change.
  const forcedResync = useCallback(() => {
    if (resyncRequestedRef.current) return;
    resyncRequestedRef.current = true;
    emit("sync-1", "");
  }, [emit]);

  // Socket logic
  useLayoutEffect(() => {
    if (!socket) {
      return;
    }

    // document-init and sync-2 both reset to authoritative server state.
    // Clearing pending is a deliberate data-loss point: un-acked edits that
    // never reached the server are dropped here (the focused field is recovered
    // one layer up by the setRenderedFields focus guard).
    const applyServerState = ({version, document}: {version: number, document: T}) => {
      const doc = structuredClone(document);
      ackRef.current = doc;
      ackVersionRef.current = version;
      pendingRef.current = [];
      viewRef.current = structuredClone(doc);
      resyncRequestedRef.current = false;
      notifySubscribers();
    };

    const handlePatch = (patch: IPatchServer) => {
      if (!viewRef.current) return;

      const pending = pendingRef.current;

      // Liveness: a head that has sat unacknowledged too long is stuck — recover.
      if (pending.length > 0 && nowMs() - pending[0].ts > PENDING_STALE_MS) {
        forcedResync();
        return;
      }

      // Own echo — version/FIFO is the correctness floor (in-order delivery on one
      // socket), the id is a preferred, timing-independent discriminator when the
      // server mirrors it.
      const isOwnEcho =
        pending.length > 0 && (
          (patch.id != null && patch.id === pending[0].id) ||
          (patch.fromVersion === ackVersionRef.current && patch.toVersion === ackVersionRef.current + 1)
        );

      if (isOwnEcho) {
        let newAck: T;
        try {
          // Adopt the server's own (schema-normalised, permission-filtered) ops —
          // this is what makes normalisation exact.
          newAck = applyOps(ackRef.current, patch.operations);
        } catch (e) {
          forcedResync();
          return;
        }
        ackRef.current = newAck;
        ackVersionRef.current = patch.toVersion;
        pending.shift();

        let newView: T;
        try {
          newView = applyOps(ackRef.current, flatten(pending));
        } catch (e) {
          forcedResync();
          return;
        }

        // With nothing left pending, _ack must equal the echo's integrity hash.
        if (pending.length === 0 && hashState(ackRef.current) !== patch.integrityCheck) {
          forcedResync();
          return;
        }

        const changed = stableStringify(newView) !== stableStringify(viewRef.current);
        viewRef.current = newView;
        if (changed) notifySubscribers();
        return;
      }

      // Foreign patch while we hold pending: the server consumed our head slot,
      // our head is provably doomed and a corrective sync-2 is already inbound in
      // socket order. Advancing here would double-repaint and emit a doomed patch.
      if (pending.length > 0) {
        return;
      }

      // Already applied / stale duplicate — silently ignore.
      if (patch.toVersion <= ackVersionRef.current) {
        return;
      }

      // Foreign patch with an empty queue: apply if it sits on our baseline.
      if (patch.fromVersion === ackVersionRef.current) {
        let newAck: T;
        try {
          newAck = applyOps(ackRef.current, patch.operations);
        } catch (e) {
          forcedResync();
          return;
        }
        if (hashState(newAck) !== patch.integrityCheck) {
          forcedResync();
          return;
        }
        ackRef.current = newAck;
        ackVersionRef.current = patch.toVersion;
        viewRef.current = newAck;
        notifySubscribers();
        return;
      }

      // We are behind or ahead of the server — recover.
      forcedResync();
    };

    const handleConnection = () => {
      // Re-seed the (possibly freshly-recreated, empty) room from the optimistic
      // view — the only carrier of un-acked edits across a reconnect.
      emit("document-default", viewRef.current);

      if (options.presence) {
        emit("presence-ping");
      }

      // Reconnect is a forced-recovery path: ordering guarantees are void.
      resyncRequestedRef.current = false;
      forcedResync();
    }

    const handlePresencePing = () => {
      if (options.presence) {
        emit("presence-ping");
      }
    }
    const handlePresenceUpdate = (present: ISyncDocumentPresent[]) => {
      presenceRef.current = present;
      notifySubscribersPresence();
    }

    let intervalPingPresence: ReturnType<typeof setInterval>;


    socket.on("document-init", applyServerState);
    socket.on("sync-2", applyServerState);
    socket.on("document-patch", handlePatch);
    socket.on("connect", handleConnection);

    if (options.presence) {
      intervalPingPresence = setInterval(() => {
        handlePresencePing();
      }, 5000);

      socket.on("presence-update", handlePresenceUpdate);
    }

    return () => {
      socket.off("document-init", applyServerState);
      socket.off("sync-2", applyServerState);
      socket.off("connect", handleConnection);
      socket.off("document-patch", handlePatch);

      if (options.presence) {
        socket.off("presence-update", handlePresenceUpdate);
      }
      clearInterval(intervalPingPresence);
    };
  }, [socket, notifySubscribers, notifySubscribersPresence, emit, options.presence, forcedResync]);

  // Function to mutate the document
  const updateDocument = useCallback((updater: (doc: T) => void) => {
    const base = viewRef.current;
    if (!base) return;

    const copy = structuredClone(base);
    updater(copy);

    const ops = jsonPatch.compare(base, copy);
    if (ops.length === 0) return;

    // Safety valve: something is wrong (server not acknowledging) — resync and
    // drop this optimistic write; the atom store still holds the value and the
    // focus guard re-emits the focused field after the sync-2.
    if (pendingRef.current.length >= PENDING_MAX) {
      forcedResync();
      return;
    }

    const fromVersion = ackVersionRef.current + pendingRef.current.length;
    const toVersion = fromVersion + 1;
    const id = genId();

    pendingRef.current.push({ id, fromVersion, toVersion, operations: ops, ts: nowMs() });
    viewRef.current = copy;

    emit("document-patch", { id, operations: ops, fromVersion, toVersion });
    // A local update does not notify when the caller owns the source of truth
    // locally — re-applying our own (possibly stale) snapshot back to subscribers
    // is what clobbers a newer local value (e.g. a derived field).
    if (!suppressLocalEcho) notifySubscribers();
  }, [emit, notifySubscribers, forcedResync, suppressLocalEcho]);

  const document = useSyncExternalStore(subscribe, getSnapshot);
  const presence = useSyncExternalStore(subscribePresence, getSnapshotPresence);

  // Optimistic monotonic version = acknowledged + pending. Incremented per local
  // write, stable on own-echo, reset on init/sync-2. Consumers use it as a
  // causality token (LayoutEmbedded, services-internal/calculator).
  const version = ackVersionRef.current + pendingRef.current.length;

  // Stable getter for the latest (optimistic) version, readable outside render.
  const getVersion = useCallback(() => ackVersionRef.current + pendingRef.current.length, []);

  return { document, updateDocument, presence, version, getVersion };
}
