import { useReducer } from 'react';
import { createContainer } from 'react-tracked';
import produce from 'immer';

export interface ILayoutFormInfos {
    childrenFieldPath: Array<string>;
}

type ActionAddPath = {
    type: "ADD_PATH";
    pathId: string;
}

type ActionRemovePath = {
    type: "REMOVE_PATH";
    pathId: string;
}

type Actions = ActionAddPath
                        | ActionRemovePath;

let initialState: ILayoutFormInfos  = {
    childrenFieldPath: [],
}

const reducer = (state: ILayoutFormInfos, action: Actions, onDispatch?: (action: Actions) => any) => {
        
    const newState = produce(state, (draft) => {
        switch (action.type) {
            case "ADD_PATH":
                if (!draft.childrenFieldPath.includes(action.pathId)) {
                    draft.childrenFieldPath.push(action.pathId);
                    if (onDispatch) onDispatch(action);
                }
                break;
                
            case "REMOVE_PATH":
                if (draft.childrenFieldPath.includes(action.pathId)) {
                    draft.childrenFieldPath.splice(draft.childrenFieldPath.indexOf(action.pathId), 1);
                    if (onDispatch) onDispatch(action);
                }
                break;
        }
    });
    return newState;
};

export const {
    Provider: FormLayoutFormInfoProvider,
    useTrackedState: useLayoutFormInfo,
    useUpdate: useLayoutFormInfoDispatch,
} = createContainer<
    ILayoutFormInfos,
    (action: Actions) => any,
    {
        onDispatch?: (action: Actions) => any,
    }
>((props) => {
    const reducerWrapper = (state: ILayoutFormInfos, action: Actions) => {
        return reducer(state, action, props.onDispatch);
    }
    
    return useReducer(reducerWrapper, initialState);
});