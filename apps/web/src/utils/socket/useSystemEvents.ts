import type { IEventLog } from "herp-types";
import { useSocketListener } from "./useSocketListener";

/**
 * @file React hook that calls a callback for each system event log the socket sends, when its source and action match.
 */

type ServerMessages = {
    "log": IEventLog
}

export default function useSystemEvents(source: string[], actions: string[], callback: (event: IEventLog) => void) {    
    useSocketListener<ServerMessages, "log">((eventLog) => {


        function isSourceMatch(rule?: string[], actual?: string[]) {
            if (!rule || rule.length === 0) return true;            // empty => all
            if (!actual || actual.length < rule.length) return false;
            // rule must be a prefix of actual
            for (let i = 0; i < rule.length; i++) {
            if (actual[i] !== rule[i]) return false;
            }
            return true;
        }

        function isActionMatch(rule?: string[], actual?: string) {
            if (!rule || rule.length === 0) return true;            // empty => all
            return rule.includes(actual || "");
        }
        
        if (isSourceMatch(source, eventLog.source) && isActionMatch(actions, eventLog.action)) {
            callback(eventLog);
        }
        
    }, "log", "/events");


}