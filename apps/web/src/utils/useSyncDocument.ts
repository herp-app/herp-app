import { useRef, useLayoutEffect, useCallback, useSyncExternalStore} from "react";
import * as jsonpatch from "fast-json-patch";
import useSocketConnection from "./socket/useSocketConnection";
import SHA256 from "crypto-js/sha256";
import encHex from "crypto-js/enc-hex";
import { IUser } from "herp-types/src/dataTypes";

type UseSyncedDocumentOptions<T> = {
  namespace?: string;
  defaultDocument?: T;
  onPatch?: (patch: jsonpatch.Operation[]) => void;
  presence?: boolean,
};

interface ISyncedDocumentPresent {
  user: IUser;
  lastSeen: string;
}

const hashState = (document: any): string => (SHA256(JSON.stringify(document)).toString(encHex));

export function useSyncedDocument<T extends object>(
  options: UseSyncedDocumentOptions<T> = {}
) {
  const { namespace = "/", defaultDocument, onPatch } = options;
  const [socket, emit] = useSocketConnection(namespace);

  // Refs to store and manage document state outside React
  const documentRef = useRef<T>(defaultDocument as T);
  const presenceRef = useRef<ISyncedDocumentPresent[]>([]);
  const patchVersionRef = useRef(0);
  const observerRef = useRef<jsonpatch.Observer<T> | null>(
    defaultDocument ? jsonpatch.observe(defaultDocument) : null
  );

  const sentDefaultDocument = useRef(false);
  if (defaultDocument && !sentDefaultDocument.current) {
    socket.emit("document-default", {test: "text"});

    if (options.presence) {
      socket.emit("presence-ping");
    }

    sentDefaultDocument.current = true;
  }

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

  // Sync check
  // useEffect(() => {
  //   // sync check
  //   const intervalId = setInterval(() => {
  //     const clientStateHash = SHA256(JSON.stringify(documentRef.current)).toString(encHex)
  //     socket.emit("sync-1", clientStateHash.toString());
  //   }, 3000);
  //   return () => {
  //     clearInterval(intervalId);
  //   }
  // }, []);

  // Socket logic
  useLayoutEffect(() => {
    const handleInit = ({version, document}: {version: number, document: T}) => {
      documentRef.current = structuredClone(document);
      observerRef.current = jsonpatch.observe(documentRef.current);
      patchVersionRef.current = version;
      notifySubscribers();
    };

    const handlePatch = (patch: {operations: jsonpatch.Operation[], fromVersion: number, toVersion: number, integrityCheck: string}) => {
      if (!documentRef.current) return;
      
      if (patch.fromVersion === patchVersionRef.current) {        
        const updatedDocument = jsonpatch.applyPatch(
          structuredClone(documentRef.current),
          patch.operations,
        ).newDocument;

        // check integrety:
        if (hashState(updatedDocument) === patch.integrityCheck) {
          documentRef.current = updatedDocument;
          observerRef.current = jsonpatch.observe(documentRef.current);
          notifySubscribers();
          return;
        }

      }

      // request sync
      socket.emit("sync-1", hashState(documentRef.current));
    };

    const handleConnection = () => {
      socket.emit("sync-1", hashState(documentRef.current));
    }

    const handlePresencePing = () => {
      if (options.presence) {
        socket.emit("presence-ping");
      }
    }
    const handlePresenceUpdate = (present: ISyncedDocumentPresent[]) => {
      presenceRef.current = present;
      notifySubscribersPresence();
    }

    let intervalPingPresence: NodeJS.Timeout;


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
      
      if (options.presence) {
        socket.off("presence-update", handlePresenceUpdate);
      }
      clearInterval(intervalPingPresence);
    };
  }, [socket, onPatch, notifySubscribers]);

  // Function to mutate the document
  const updateDocument = (updater: (doc: T) => void) => {
    if (!documentRef.current || !observerRef.current) return;

    const copy = structuredClone((documentRef.current));
    updater(copy);

    const patch = jsonpatch.compare(documentRef.current, copy);

    if (patch.length > 0) {
      emit("document-patch", {
        operations: patch,
        fromVersion: patchVersionRef.current,
        toVersion: patchVersionRef.current + 1,
      });
      patchVersionRef.current++;
      documentRef.current = copy;
      observerRef.current = jsonpatch.observe(copy);
      notifySubscribers();
    }
  };

  const document = useSyncExternalStore(subscribe, getSnapshot);
  const presence = useSyncExternalStore(subscribePresence, getSnapshotPresence);

  return { document, updateDocument, presence};
}