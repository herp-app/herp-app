import type { ISystemLogMessage, SystemLogVariant } from 'herp-types';
import React, { createContext, useContext, useReducer, useCallback } from 'react';
import axios from 'axios';
import Config from '../../Config';

const MAX_LOG_ENTRIES = 50;

export interface SystemLogMessageEntry extends ISystemLogMessage {
    closed: boolean;
}

interface SystemLogMessagesState {
    messages: SystemLogMessageEntry[];
}

type Actions = {
    type: "ADD";
    message: ISystemLogMessage;
    sendToServer?: boolean;
} | {
    type: "CLOSE";
    id: string;
} | {
    type: "CLEAR_ALL";
};

const initialState: SystemLogMessagesState = {
    messages: [],
};

function reducer(state: SystemLogMessagesState, action: Actions): SystemLogMessagesState {
    switch (action.type) {
        case "ADD": {
            // Prevent duplicate consecutive messages
            const lastMsg = state.messages[state.messages.length - 1];
            if (lastMsg && lastMsg.message === action.message.message && !lastMsg.closed) {
                return state;
            }

            const newMessages = [
                ...state.messages,
                { ...action.message, closed: false },
            ].slice(-MAX_LOG_ENTRIES);

            return { ...state, messages: newMessages };
        }
        case "CLOSE": {
            return {
                ...state,
                messages: state.messages.map(m =>
                    m.id === action.id ? { ...m, closed: true } : m
                ),
            };
        }
        case "CLEAR_ALL": {
            return { ...state, messages: [] };
        }
        default:
            return state;
    }
}

const SystemLogMessagesStateContext = createContext<SystemLogMessagesState>(initialState);
const SystemLogMessagesDispatchContext = createContext<React.Dispatch<Actions>>(() => {});

export function SystemLogMessagesProvider({ children }: { children: React.ReactNode }) {
    const [state, dispatch] = useReducer(reducer, initialState);

    return (
        <SystemLogMessagesStateContext.Provider value={state}>
            <SystemLogMessagesDispatchContext.Provider value={dispatch}>
                {children}
            </SystemLogMessagesDispatchContext.Provider>
        </SystemLogMessagesStateContext.Provider>
    );
}

export function useSystemLogMessagesState() {
    return useContext(SystemLogMessagesStateContext);
}

export function useSystemLogMessagesDispatch() {
    return useContext(SystemLogMessagesDispatchContext);
}

export function useSystemLogMessage() {
    const dispatch = useSystemLogMessagesDispatch();

    const addMessage = useCallback((message: ISystemLogMessage, sendToServer: boolean = false) => {
        dispatch({ type: "ADD", message, sendToServer });

        if (sendToServer) {
            axios.post(`${Config.backend_uri}/system-log-messages`, {
                message: message.message,
                category: message.category,
                variant: message.variant,
                details: message.details,
                source: "client",
                timestamp: message.timestamp,
            }).catch(() => {
                // silently fail - don't cause infinite loop
            });
        }
    }, [dispatch]);

    const closeMessage = useCallback((id: string) => {
        dispatch({ type: "CLOSE", id });
    }, [dispatch]);

    const clearAll = useCallback(() => {
        dispatch({ type: "CLEAR_ALL" });
    }, [dispatch]);

    return { addMessage, closeMessage, clearAll };
}
