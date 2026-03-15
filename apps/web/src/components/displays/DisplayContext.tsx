import React from 'react';
import { createContainer } from 'react-tracked';
import {produce} from "immer";
import type { IDisplayState, ISchema, IValues, Layout2Field } from 'herp-types';

export type DisplayStateActions = {
    type: "SET_LAYOUT";
 };

const reducer = (state: IDisplayState , action: DisplayStateActions) => {
    const newState = produce(state, draftState => {
        switch (action.type) {
            case "SET_LAYOUT":

                break;
        }
    });
    return newState;
};


export const {
    Provider: DisplayProvider,
    useTrackedState: useDisplayState,
    useUpdate: useDisplayDispatch,
} = createContainer<IDisplayState, (action: DisplayStateActions) => any, {
    schema: ISchema;
    values: IValues;
    layouts2?: Layout2Field;
}>((props) => {
    const { schema, values, layouts2 } = props;

    const state: IDisplayState = {
        schema,
        values,
        layouts2,
    }

    return React.useReducer(reducer, state);
});
