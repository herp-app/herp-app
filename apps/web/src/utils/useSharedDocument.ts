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
};

const hashState = (document: any): string => (SHA256(stableStringify(document)).toString(encHex));

export function useSharedDocument<T extends object>(
  options: UseSharedDocumentOptions<T> = {}
) {
  const { namespace = "/", defaultDocument, onPatch, enabled = true } = options;
  // A disabled hook passes null — useSocketConnection then neither creates
  // nor connects any socket (especially not the root "/" one).
  const [socket, emit] = useSocketConnection(enabled ? namespace : null, {disconnectOnUnmount: true});

  // Refs to store and manage document state outside React
  const documentRef = useRef<T>(defaultDocument as T);
  const preOptimisticDocRef = useRef<T | null>(null);
  const presenceRef = useRef<ISyncDocumentPresent[]>([]);
  const patchVersionRef = useRef(0);
  const observerRef = useRef<jsonPatch.Observer<T> | null>(
    defaultDocument ? jsonPatch.observe(defaultDocument) : null
  );
  // Subscribers for useSyncExternalStore
  const subscribers = useRef(new Set<() => void>());

  const subscribe = useCallback((callback: () => void) => {
    subscribers.current.add(callback);
    return () => {
      subscribers.current.delete(callback);
    };
  }, []);

  const getSnapshot = useCallback(() => {
    return documentRef.current;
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

  // Socket logic
  useLayoutEffect(() => {
    if (!socket) {
      return;
    }
    const handleInit = ({version, document}: {version: number, document: T}) => {
      documentRef.current = structuredClone(document);
      observerRef.current = jsonPatch.observe(documentRef.current);
      patchVersionRef.current = version;
      notifySubscribers();
    };

    const handlePatch = (patch: IPatchServer) => {
      if (!documentRef.current) return;

      if (patch.fromVersion === patchVersionRef.current) {
        try {
          const updatedDocument = jsonPatch.applyPatch(
            structuredClone(documentRef.current),
            patch.operations,
          ).newDocument;

          // check integrity:
          if (hashState(updatedDocument) === patch.integrityCheck) {
            documentRef.current = updatedDocument;
            observerRef.current = jsonPatch.observe(documentRef.current);
            patchVersionRef.current = patch.toVersion;
            notifySubscribers();
            return;
          }
        } catch (e) {
          // Patch application failed, fall through to sync
        }
      }

      // Patch already applied (optimistic update echo):
      if (patch.toVersion === patchVersionRef.current) {
        if (hashState(documentRef.current) === patch.integrityCheck) {
          preOptimisticDocRef.current = null;
          return;
        }

        // Hash mismatch — server schema validation modified the document.
        // Apply server's authoritative operations to the pre-optimistic document.
        if (preOptimisticDocRef.current) {
          try {
            const serverDocument = jsonPatch.applyPatch(
              structuredClone(preOptimisticDocRef.current),
              patch.operations,
            ).newDocument;

            if (hashState(serverDocument) === patch.integrityCheck) {
              documentRef.current = serverDocument as T;
              observerRef.current = jsonPatch.observe(documentRef.current);
              preOptimisticDocRef.current = null;
              notifySubscribers();
              return;
            }
          } catch (e) {
            // Fall through to sync
          }
        }

        preOptimisticDocRef.current = null;
      }

      // request sync
      emit("sync-1", hashState(documentRef.current));
    };

    const handleConnection = () => {
      emit("document-default", documentRef.current);

      if (options.presence) {
        emit("presence-ping");
      }

      emit("sync-1", hashState(documentRef.current));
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


    socket.on("document-init", handleInit);
    socket.on("sync-2", handleInit);
    socket.on("document-patch", handlePatch);
    socket.on("connect", handleConnection);

    if (options.presence) {
      intervalPingPresence = setInterval(() => {
        handlePresencePing();
      }, 5000);

      socket.on("presence-update", handlePresenceUpdate);
    }

    return () => {
      socket.off("document-init", handleInit);
      socket.off("sync-2", handleInit);
      socket.off("connect", handleConnection);
      socket.off("document-patch", handlePatch);

      if (options.presence) {
        socket.off("presence-update", handlePresenceUpdate);
      }
      clearInterval(intervalPingPresence);
    };
  }, [socket, onPatch, notifySubscribers, notifySubscribersPresence, emit, options.presence]);

  // Function to mutate the document
  const updateDocument = useCallback((updater: (doc: T) => void) => {
    if (!documentRef.current || !observerRef.current) return;

    preOptimisticDocRef.current = structuredClone(documentRef.current);

    const copy = structuredClone((documentRef.current));
    updater(copy);

    const patch = jsonPatch.compare(documentRef.current, copy);

    if (patch.length > 0) {
      emit("document-patch", {
        operations: patch,
        fromVersion: patchVersionRef.current,
        toVersion: patchVersionRef.current + 1,
      });
      patchVersionRef.current++;
      documentRef.current = copy;
      observerRef.current = jsonPatch.observe(copy);
      notifySubscribers();
    }
  }, [emit, notifySubscribers]);

  const document = useSyncExternalStore(subscribe, getSnapshot);
  const presence = useSyncExternalStore(subscribePresence, getSnapshotPresence);

  // Stable getter for the latest (optimistic) version, readable outside render.
  // Useful for causality tokens that must reflect the most recent updateDocument call,
  // not the version captured at the previous render.
  const getVersion = useCallback(() => patchVersionRef.current, []);

  return { document, updateDocument, presence, version: patchVersionRef.current, getVersion };
}
