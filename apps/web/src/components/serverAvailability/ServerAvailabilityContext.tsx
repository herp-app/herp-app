import React from 'react';
import { createContainer } from 'react-tracked';
import { produce } from 'immer';

interface ServerAvailabilityState {
    available: boolean;
    retryDelay: number;
    nextRetryAt: number | null;
}

type Actions =
    | { type: 'SERVER_DOWN' }
    | { type: 'SERVER_UP' }
    | { type: 'RETRY_FAILED' }
    | { type: 'SET_NEXT_RETRY'; nextRetryAt: number };

const INITIAL_DELAY = 10;
const MAX_DELAY = 300;
export const SERVER_BAR_HEIGHT = 48;

const initialState: ServerAvailabilityState = {
    available: true,
    retryDelay: INITIAL_DELAY,
    nextRetryAt: null,
};

const reducer = (state: ServerAvailabilityState, action: Actions) => {
    return produce(state, draft => {
        switch (action.type) {
            case 'SERVER_DOWN':
                if (!draft.available) return;
                draft.available = false;
                draft.retryDelay = INITIAL_DELAY;
                draft.nextRetryAt = Date.now() + INITIAL_DELAY * 1000;
                break;
            case 'SERVER_UP':
                draft.available = true;
                draft.retryDelay = INITIAL_DELAY;
                draft.nextRetryAt = null;
                break;
            case 'RETRY_FAILED':
                const newDelay = Math.min(draft.retryDelay * 2, MAX_DELAY);
                draft.retryDelay = newDelay;
                draft.nextRetryAt = Date.now() + newDelay * 1000;
                break;
            case 'SET_NEXT_RETRY':
                draft.nextRetryAt = action.nextRetryAt;
                break;
        }
    });
};

const useValue = () => React.useReducer(reducer, initialState);

export const {
    Provider: ServerAvailabilityProvider,
    useTrackedState: useServerAvailability,
    useUpdate: useServerAvailabilityDispatch,
} = createContainer(useValue);
