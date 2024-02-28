import React from 'react';
import { createContainer } from 'react-tracked';
import {produce} from "immer";
import { IDisplayState } from './IDisplay';
import { ISchema } from '../fields/ISchema';
import { LayoutField } from '../layout/ILayout';
import { IValues } from '../../app/IApp';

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
    layouts?: LayoutField;
}>((props) => {
    const { schema, values, layouts } = props;

    const state: IDisplayState = {
        schema,
        values,
        layouts,
    }
    
    return React.useReducer(reducer, state);
});