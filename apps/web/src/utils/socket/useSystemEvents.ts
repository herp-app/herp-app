import type { SystemEventsServer } from "herp-types";
import { useSocketListener } from "./useSocketListener";

export default function useSystemEvents<N extends keyof SystemEventsServer>(eventName: N, callback: (event: SystemEventsServer[N]) => void) {    
    useSocketListener<SystemEventsServer, N>((updateEvent) => {
        callback(updateEvent)
    }, eventName, "/events");
}