import type { INotification, INotificationInstance, INotificationState } from 'herp-types';
import React from 'react';
import { createContainer } from 'react-tracked';
import {produce} from "immer";
// import BellSound from "../../assets/sounds/bell.mp3";



  
type Actions = {
    type: "NEW";
    notification: INotification;
} | {
    type: "CLOSE";
    id: number,
} | {
    type: "HIDE";
    id: number,
};

let idCounter: number = 0;

let initialState: INotificationState = {
    notifications: [],
}



const reducer = (state: INotificationState , action: Actions) => {
    const newState = produce(state, draftState => {
        switch (action.type) {
            case "NEW":
                const lastNotification = state.notifications[state.notifications.length - 1];

                // prevent spamming of notification with same message!
                if (lastNotification && action.notification.message === lastNotification.message) {
                    return;
                }

                const newNotification: INotificationInstance = {
                    ...action.notification,
                    id: idCounter++,
                    closed: false,
                    hidden: false,
                    date: new Date(),
                    modified: new Date(),
                }
                if (action.notification.sound !== false || action.notification.sound === undefined) {
                    // const audio = new Audio(BellSound.default);
                    // audio.play();
                }
                draftState.notifications.push(newNotification);
                break;
            case "CLOSE":
                const closeIndex = draftState.notifications.findIndex(item => item.id === action.id);
                if (draftState.notifications[closeIndex].closed) {
                    return
                }
                if (closeIndex >= 0) {
                    draftState.notifications[closeIndex].closed = true;
                    draftState.notifications[closeIndex].hidden = true;
                    draftState.notifications[closeIndex].modified = new Date();
                }
                break;
            case "HIDE":
                const hideIndex = draftState.notifications.findIndex(item => item.id === action.id);
                if (draftState.notifications[hideIndex].closed) {
                    return
                }
                if (hideIndex >= 0) {
                    draftState.notifications[hideIndex].hidden= true;
                    draftState.notifications[hideIndex].modified = new Date();
                }
                break;
        }
    });

    return newState;
};

const useValue =  () => React.useReducer(reducer, initialState);

export const {
    Provider: NotificationProvider,
    useTrackedState: useNotificationState,
    useUpdate: useNotificationDispatch,
} = createContainer(useValue);