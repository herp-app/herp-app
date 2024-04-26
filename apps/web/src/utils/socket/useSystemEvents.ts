import { SystemEventsServer } from "herp-types";
import { useSocket } from "../useSocket";

export default function useSystemEvents<N extends keyof SystemEventsServer>(eventName: N, callback: (event: SystemEventsServer[N]) => void) {
    
    useSocket<SystemEventsServer, N>((updateEvent) => {
        callback(updateEvent)
    }, eventName, "/events");
}