import type { IEventLog } from "herp-types";
import { useSocketListener } from "./useSocketListener";

type ServerMessages = {
    "log": IEventLog
}

export default function useSystemEvents(source: string[], actions: string[], callback: (event: IEventLog) => void) {    
    useSocketListener<ServerMessages, "log">((eventLog) => {


        function isSourceMatch(rule?: string[], actual?: string[]) {
            if (!rule || rule.length === 0) return true;            // leer => alle
            if (!actual || actual.length < rule.length) return false;
            // rule muss Prefix von actual sein
            for (let i = 0; i < rule.length; i++) {
            if (actual[i] !== rule[i]) return false;
            }
            return true;
        }

        function isActionMatch(rule?: string[], actual?: string) {
            if (!rule || rule.length === 0) return true;            // leer => alle
            return rule.includes(actual || "");
        }
        
        if (isSourceMatch(source, eventLog.source) && isActionMatch(actions, eventLog.action)) {
            callback(eventLog);
        }
        
    }, "log", "/events");


}