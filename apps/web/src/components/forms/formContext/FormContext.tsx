import type { IUser } from 'herp-types';
import type { FieldPath, FormFieldStates, IFormFieldState, IFormState, ISchema, IValues, IFieldMultiple } from 'herp-types';
import React, { useCallback, useEffect } from 'react';
import { createContainer, getUntrackedObject } from 'react-tracked';
import * as _ from "lodash";
import {produce} from "immer";
import { schemaRunner } from './schemaRunner';
import { generateFieldState } from './generateFieldState';
import { ValidationError } from 'yup';
import { untrackDeep } from '../../../utils/helper';
import { getFieldValidation } from '../SchemaValidator';
import { FormValidationModes } from 'herp-types';
import { getFieldSettingsBySchemaPath } from './getFieldSettings';


// Some context actions not needed for collaboration
type InternalAction =
  | FormStateActions
  | { type: "__BATCH__"; actions: FormStateActions[] };


export type FormStateActions = {
    type: "SET_ERROR";
    error: string;
    fieldPath: FieldPath;
} | {
    type: "REMOVE_ALL_ERRORS";
} | {
    type: "CLEAR_COLLABORATION";
} | {
    type: "REMOVE_ERROR";
    fieldPath: FieldPath;
} | {
    type: "SHOW_ERROR";
    fieldPath: FieldPath;
} | {
    type: "SET_EDITORS";
    fieldPath: FieldPath;
    users: Array<string>;
} | {
    type: "TOUCHED";
    fieldPath: FieldPath;
} | {
    type: "VALIDATE_ALL";
} | {
    type: "SET_PRESENCE";
    users: IFormState["presence"];
} | {
    type: "SET_COLLABORATORS";
    users: IFormState["collaborators"];
} | {
    type: "SET_RENDERED_FIELDS";
    renderedFields: IFormState["renderedFields"];
    collaborators: IFormState["collaborators"];
} | {
    type: "SET_VALUE";
    value: unknown;
    silent?: boolean;
    fieldPath: FieldPath;
    userId?: string;
    meta?: {[key: string]: unknown};
    excluded?: boolean;
} | {
    type: "ADD_VALUE_TO_MULTIPLE";
    schemaPath: FieldPath;
    value?: unknown;
    silent?: boolean;
    fieldPath: FieldPath;
    userId?: string;
    meta?: {[key: string]: unknown};
    excluded?: boolean;
} | {
    type: "REMOVE_VALUE_FROM_MULTIPLE";
    schemaPath: FieldPath;
    value?: unknown;
    silent?: boolean;
    fieldPath: FieldPath;
    userId?: string;
    meta?: {[key: string]: unknown};
    excluded?: boolean;
} | {
    type: "SET_FOCUS";
    silent?: boolean;
    fieldPath: FieldPath;
    userId?: string;
    meta?: {[key: string]: unknown};
    excluded?: boolean;
} | {
    type: "SET_BLOCK";
    selectedKey?: string;
    silent?: boolean;
    fieldPath: FieldPath;
    userId?: string;
    meta?: {[key: string]: unknown};
    excluded?: boolean;
};

const regExpEscape = (expression: string) => {
    return expression.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
}

const validateField = (fieldState: IFormFieldState, value: unknown, formConfiguration: IFormState["formConfiguration"], renderedFields: IFormState["renderedFields"], schema: ISchema): boolean => {
    const field = getFieldSettingsBySchemaPath(schema, fieldState.schemaPath);
    if (!field) {
        return true;
    }
    const validate = 
        field.fieldType === "block" ?  getFieldValidation({...field, fieldType: "string"}, {mode: formConfiguration.mode})
        : getFieldValidation(field, {mode: formConfiguration.mode});

    let valid = false;
    try {
        const casted = validate.validateSync(value);
        fieldState.value = casted;
        fieldState.error = null;
        valid = true;
    } catch (e: unknown) {
        if (e instanceof ValidationError) {
            if (e.path && renderedFields[e.path]) {
                renderedFields[e.path].error = e.message;
            } else {
                fieldState.error = e.message;
            }
        } else {
            console.log("Unintended error in value validation", e);
        }
    }

    return valid;
}

// Add custom onChange hook feature
type ListenerFunction = (state: IFormState) => void;

const onChangeListener = new Map<string, Set<ListenerFunction>>();
const useFormOnChange = (callback: ListenerFunction) => {
  const { _hid } = useFormState();

  useEffect(() => {
    const key = _hid.toString();
    const set = onChangeListener.get(key) ?? new Set<ListenerFunction>();
    set.add(callback);
    onChangeListener.set(key, set);

    return () => {
      const current = onChangeListener.get(key);
      if (!current) return;
      current.delete(callback);
      if (current.size === 0) onChangeListener.delete(key);
    };
  }, [_hid, callback]);
};

const useNotifyOnChange = (state: IFormState) => {
  useEffect(() => {
    const set = onChangeListener.get(state._hid.toString());
    if (!set) return;
    for (const fn of set) fn(state);
  }, [state._hid, state]);
};


const reducer = (state: IFormState , action: InternalAction): IFormState => {
    if (action.type === "__BATCH__") {
        // Keep the last full remote snapshot update and apply all other actions in order.
        // Dropping SET_RENDERED_FIELDS entirely causes remote sync updates to be lost.
        const actions = action.actions;
        const lastRenderedFieldsActionIndex = actions
            .map((a, index) => ({ a, index }))
            .filter(({ a }) => a.type === "SET_RENDERED_FIELDS")
            .map(({ index }) => index)
            .pop();

        return actions.reduce((s, a, index) => {
            if (a.type === "SET_RENDERED_FIELDS" && index !== lastRenderedFieldsActionIndex) {
                return s;
            }
            return reducer(s, a as InternalAction);
        }, state);
    }

    const newState = produce(state, draftState => {


        const presenceToCollaborator = (draftState: IFormState, editUser: string) => {
            if (draftState.collaborators.find(editor => editor.user._hid === editUser) === undefined) {
                const presenceUser = draftState.presence.find(editor2 => editor2.user._hid === editUser);
                if (presenceUser) {
                    draftState.collaborators.push(presenceUser);
                }
            }
        }

        switch (action.type) {
            case "SET_ERROR":
                draftState.renderedFields[action.fieldPath.join(".")].error = action.error;
                break;
            case "REMOVE_ERROR":
                draftState.renderedFields[action.fieldPath.join(".")].error = null;
                break;
            case "REMOVE_ALL_ERRORS":
                for (const fieldName of Object.keys(draftState.renderedFields)) {
                    draftState.renderedFields[fieldName].error = null;
                }
                break;
            case "CLEAR_COLLABORATION":
                for (const fieldName of Object.keys(draftState.renderedFields)) {
                    draftState.renderedFields[fieldName].edits= [];
                }
                break;

            case "SET_BLOCK":
                const setBlockUser = action.userId ? action.userId : draftState.user._hid;
                const setBlockPath = action.fieldPath.join(".");

                // Prevent code to run if no real change is requested
                if (!draftState.renderedFields[setBlockPath]) {
                    break;
                }
                if (action.selectedKey === draftState.renderedFields[setBlockPath].value) {
                    break;
                }

                // Set all changed metadata of the field
                draftState.renderedFields[setBlockPath].value = action.selectedKey;
                draftState.renderedFields[setBlockPath].changed = true;
                draftState.renderedFields[setBlockPath].touched = true;

                if (!action.selectedKey) {
                    return;
                }

                // Exclude all subpath of the block -> excluded fields will not be added to result object in onSubmit. So only one block tree is excluded: false
                let pathBlockList: Array<string> = [];
                for (const fieldPath of Object.keys(draftState.renderedFields)) {
                    // first check if a child block field added its path to the block list. if yes all child fields will be excluded by the block field itself
                    if (pathBlockList.filter((value) => fieldPath.startsWith(value)).length > 0) {
                        continue;
                    }

                    if (fieldPath.startsWith(setBlockPath)) {
                        draftState.renderedFields[fieldPath].excluded = true;
                    }

                    const pathToInclude = [setBlockPath, action.selectedKey].join(".");
                    if (fieldPath.startsWith(pathToInclude)) {
                        const blockField = getFieldSettingsBySchemaPath(draftState.schema, draftState.renderedFields[fieldPath].schemaPath);
                        if (blockField?.fieldType === "block") {
                            pathBlockList.push(fieldPath);
                        }
                        draftState.renderedFields[fieldPath].excluded = false;
                    }
                }

                // loop through path and check if the set value is inside multiple fields
                action.fieldPath.forEach((element, key) => {
                    if (!isNaN(Number(element))) {
                        // this part is an array so lets update the arrays values
                        const pathOfArray = action.fieldPath.slice(0, key);
                        const pathOfValue = action.fieldPath.slice(key, action.fieldPath.length);
                        const arrayField = draftState.renderedFields[pathOfArray.join(".")];
                        if (arrayField && typeof arrayField.value === "object") {
                            _.set(arrayField.value as object, pathOfValue, {});
                        }
                    }
                });
                

                // SETTING EDIT USER
                // remove found index to keep set_values on the same field path clean
                const blockIndex = draftState.renderedFields[setBlockPath].edits.findIndex(editor => editor.userId === setBlockUser)
                if (blockIndex >= 0) {
                    draftState.renderedFields[setBlockPath].edits.splice(blockIndex, 1);
                }
                // add latest edit to the end of the array
                draftState.renderedFields[setBlockPath].edits.push({
                    userId: setBlockUser,
                });
                presenceToCollaborator(draftState, setBlockUser);

                break;
            
            case "SET_VALUE":
                const setValuePath = action.fieldPath.join(".");
                // Skip when field not exists
                if (!draftState.renderedFields[setValuePath]) {
                    break;
                }
                // skip when value is not changed
                if (action.value === draftState.renderedFields[setValuePath].value) {
                    break;
                }

                // set field meta data
                draftState.renderedFields[setValuePath].value = action.value;
                draftState.renderedFields[setValuePath].changed = true;
                draftState.renderedFields[setValuePath].touched = true;

                // validate new value
                const editUser = action.userId ? action.userId : draftState.user._hid;
                validateField(draftState.renderedFields[setValuePath], action.value, draftState.formConfiguration, draftState.renderedFields, draftState.schema);

                // loop through path and check if the set value is inside multiple fields
                action.fieldPath.forEach((element, key) => {
                    if (!isNaN(Number(element))) {
                        // this part is an array so lets update the arrays values
                        const pathOfArray = action.fieldPath.slice(0, key);
                        const pathOfValue = action.fieldPath.slice(key, action.fieldPath.length);
                        const arrayField = draftState.renderedFields[pathOfArray.join(".")];
                        if (arrayField && typeof arrayField.value === "object") {
                            _.set(arrayField.value as object, pathOfValue, action.value);
                        }
                    }
                });


                if (action.silent) {
                    break;
                }

                // SETTING EDIT USER
                // remove found index to keep set_values on the same field path clean
                const editIndex = draftState.renderedFields[setValuePath].edits.findIndex(editor => editor.userId === editUser)
                if (editIndex >= 0) {
                    draftState.renderedFields[setValuePath].edits.splice(editIndex, 1);
                }
                // add latest edit to the end of the array
                draftState.renderedFields[setValuePath].edits.push({
                    userId: editUser,
                });

                presenceToCollaborator(draftState, editUser);
                break;

            case "SET_EDITORS":
                const path = action.fieldPath.join(".");
                const current = draftState.renderedFields[path]?.edits ?? [];

                const next = action.users.map(userId => ({ userId }));

                const same =
                    current.length === next.length &&
                    current.every((e, i) => e.userId === next[i].userId);

                if (same) break;

                draftState.renderedFields[path].edits = next;
                break;

            case "SET_FOCUS":
                  const userId = action.userId ? action.userId : draftState.user._hid;
                const nextPath = action.fieldPath ? action.fieldPath.join(".") : "";

                // Find current focused field for this user
                let currentPath: string | null = null;
                for (const fp of Object.keys(draftState.renderedFields)) {
                    if (draftState.renderedFields[fp].focus.some(f => f.userId === userId)) {
                    currentPath = fp;
                    break;
                    }
                }

                // No-op if already focused on same field
                if (currentPath === nextPath) break;

                // Remove focus from old
                if (currentPath) {
                    const idx = draftState.renderedFields[currentPath].focus.findIndex(f => f.userId === userId);
                    if (idx >= 0) draftState.renderedFields[currentPath].focus.splice(idx, 1);
                }

                // Add focus to new
                if (draftState.renderedFields[nextPath]) {
                    draftState.renderedFields[nextPath].focus.push({ userId });
                }
                break;

            case "TOUCHED":
                const touchedPath = action.fieldPath.join(".");
                draftState.renderedFields[touchedPath].touched = true;
                draftState.renderedFields[touchedPath].errorShow = true;
                validateField(draftState.renderedFields[touchedPath], draftState.renderedFields[touchedPath].value, draftState.formConfiguration, draftState.renderedFields, draftState.schema);
                break;

            case "SHOW_ERROR":
                const showErrorPath = action.fieldPath.join(".");
                draftState.renderedFields[showErrorPath].errorShow = true;
                break;

            case "ADD_VALUE_TO_MULTIPLE":
                draftState.renderedFields[action.fieldPath.join(".")].changed = true;

                // find all elements start with the path to get next index
                const filterSearch = new RegExp("^" + regExpEscape(action.fieldPath.join(".")) + ".[0-9]+$"); // Path regexp to get all keys
                const arrayEntries = Object.keys(draftState.renderedFields).filter(fieldPath => fieldPath.match(filterSearch)); // All existing entries on that path level

                // get the field from the schema to generate a new value entry
                const field = getFieldSettingsBySchemaPath(draftState.schema, action.schemaPath);
                if (!field || field.fieldType !== "multiple" || !field.items) {
                    break;
                }
                generateFieldState({
                    field: (field as IFieldMultiple).items,
                    value: action.value ? action.value : "",
                    path: [...action.fieldPath, arrayEntries.length.toString()],
                    renderedFieldsStates: draftState.renderedFields,
                    schemaPath: [...action.schemaPath, "items"],
                    formConfiguration: draftState.formConfiguration,
                });

                // Add the values also to the cumulative array field values
                const cumulativeArrayPathAdd = action.fieldPath.join(".");
                const cumulativeValueAdd = draftState.renderedFields[cumulativeArrayPathAdd].value;
                if (Array.isArray(cumulativeValueAdd)) {
                    draftState.renderedFields[cumulativeArrayPathAdd].value = [...cumulativeValueAdd, action.value ? action.value : ""];
                } else {
                    draftState.renderedFields[cumulativeArrayPathAdd].value = [action.value ? action.value : ""];
                }

                const editAddValueUser = action.userId ? action.userId : draftState.user._hid;
                // remove found index
                const editedValueIndex = draftState.renderedFields[cumulativeArrayPathAdd].edits.findIndex(editor => editor.userId === editAddValueUser)
                if (editedValueIndex >= 0) {
                    draftState.renderedFields[cumulativeArrayPathAdd].edits.splice(editedValueIndex, 1);
                }

                // add latest edit to the end of the array
                draftState.renderedFields[cumulativeArrayPathAdd].edits.push({
                    userId: editAddValueUser,
                });

                presenceToCollaborator(draftState, editAddValueUser);
                break;

            case "REMOVE_VALUE_FROM_MULTIPLE":
               draftState.renderedFields[action.fieldPath.slice(0, -1).join(".")].changed = true;
                if (draftState.renderedFields[action.fieldPath.join(".")]) draftState.renderedFields[action.fieldPath.join(".")].changed = true;

                // find all elements start with the path to get next index
                const arrayLength = Object.keys(draftState.renderedFields).filter(fieldPath => fieldPath.match(new RegExp("^" + regExpEscape(action.fieldPath.slice(0, -1).join(".")) + ".[0-9]+$")));
                const keysToRemove = Object.keys(draftState.renderedFields).filter(fieldPath => fieldPath.match(new RegExp("^" + regExpEscape(action.fieldPath.join(".")))));
                
                // Remove all keys
                for (const key of keysToRemove) {
                    delete draftState.renderedFields[key];
                }

                // move all indexes after the removed index one step back to fill the gap of the deletion and prevent react for render issues.
                for (const ePath of arrayLength) {
                    const elementPath: FieldPath = ePath.split(".");
                    const currentIndex: number = Number(elementPath[elementPath.length - 1]);

                    if (currentIndex > Number(action.fieldPath[action.fieldPath.length - 1])) {
                        const keysToSwap = Object.keys(draftState.renderedFields).filter(fieldPath => fieldPath.match(new RegExp("^" + regExpEscape(elementPath.join(".")))));
                        for (const oldKey of keysToSwap) {
                            const newKey = oldKey.replace(new RegExp("^" + regExpEscape(elementPath.join("."))), elementPath.slice(0, -1).join(".") + "." + (currentIndex - 1));
                            draftState.renderedFields[newKey] = draftState.renderedFields[oldKey] ;

                            delete draftState.renderedFields[oldKey];
                        }
                    }
                }

                // delete also from cumulative array value because some field widgets are using this instead of single field blocks
                const cumulativeArrayPath = action.fieldPath.slice(0, -1).join(".");
                const cumulativeValue = draftState.renderedFields[cumulativeArrayPath].value;
                if (Array.isArray(cumulativeValue)) {
                    const indexToRemove = Number(action.fieldPath[action.fieldPath.length - 1]);
                    draftState.renderedFields[cumulativeArrayPath].value = cumulativeValue.filter((item, index) => index !== indexToRemove);
                } else {
                    draftState.renderedFields[cumulativeArrayPath].value = [];
                }

                // Set editor
                const editRemoveValueUser = action.userId ? action.userId : draftState.user._hid;
                // remove found index
                const editRemoveValueIndex = draftState.renderedFields[cumulativeArrayPath].edits.findIndex(editor => editor.userId === editRemoveValueUser)
                if (editRemoveValueIndex >= 0) {
                    draftState.renderedFields[cumulativeArrayPath].edits.splice(editRemoveValueIndex, 1);
                }

                // add latest edit to the end of the array
                draftState.renderedFields[cumulativeArrayPath].edits.push({
                    userId: editRemoveValueUser,
                });


                if (draftState.collaborationId){
                    presenceToCollaborator(draftState, editRemoveValueUser);
                }
                break;

                case "VALIDATE_ALL":
                    for (const key of Object.keys(draftState.renderedFields)) {
                        draftState.renderedFields[key].errorShow = true;
                        validateField(draftState.renderedFields[key], draftState.renderedFields[key].value, draftState.formConfiguration, draftState.renderedFields, draftState.schema);
                    }
                    break;
                
                case "SET_PRESENCE":
                    {
                        const currentPresence = draftState.presence ?? [];
                        const nextPresence = action.users ?? [];

                        const sameLength = currentPresence.length === nextPresence.length;
                        let sameUsers = sameLength;

                        if (sameUsers) {
                            const currentIds = new Set(
                                currentPresence.map((entry) => entry.user?._hid?.toString())
                            );
                            for (const entry of nextPresence) {
                                const nextId = entry.user?._hid?.toString();
                                if (!currentIds.has(nextId)) {
                                    sameUsers = false;
                                    break;
                                }
                            }
                        }

                        if (!sameUsers) {
                            draftState.presence = nextPresence;
                        }
                    }
                    break;

                case "SET_RENDERED_FIELDS":
                    // only alter changed values to prevent all fields to rerender!
                    if (action.renderedFields) {
                        for (const [fieldName, fieldState] of Object.entries(action.renderedFields)) {
                            if (!_.isEqual(draftState.renderedFields[fieldName], fieldState)) {
                                draftState.renderedFields[fieldName] = fieldState;
                                // value update from yjs server can sometimes be behind when typing very fast. This leads to overwrite the new value with an slightly older one.
                                // react then doesn't know where to put the curser and moves it to the end of the string. This leads in jumping and writing at the end of the text instead of editing.
                                // This is a fix where we don't change the value when the user has the field in focus.
                                if (draftState.renderedFields[fieldName].focus.find(focusedUser => focusedUser.userId === draftState.user._hid)) {
                                    draftState.renderedFields[fieldName].value = state.renderedFields[fieldName].value;
                                }
                            }
                        }
                    }

                    if (action.collaborators && !_.isEqual(draftState.collaborators, action.collaborators)) {
                        draftState.collaborators = action.collaborators ? action.collaborators : [];
                    }

                    break;
                
                case "SET_COLLABORATORS":
                    draftState.collaborators = action.users;
                    break;
        }
    });
    return newState;
};



const stateValueBuilder = (schema: ISchema, values: IValues, formConfiguration: IFormState["formConfiguration"]): FormFieldStates => {
    // mutable variable
    let renderedFieldsStates: FormFieldStates = {};
    schemaRunner({schema, values, path: [], renderedFieldsStates, formConfiguration});

    if (formConfiguration.validateOnLoad) {
        for (const key of Object.keys(renderedFieldsStates)) {
            renderedFieldsStates[key].errorShow = true;
            validateField(renderedFieldsStates[key], renderedFieldsStates[key].value, formConfiguration, renderedFieldsStates, schema);
        }
    }

    return renderedFieldsStates;
}




const useFormDispatch = () => {
  const dispatch = useDispatch();

  const queueRef = React.useRef<FormStateActions[]>([]);
  const scheduledRef = React.useRef(false);
  const flushingRef = React.useRef(false);

  return React.useCallback((action: FormStateActions) => {
    queueRef.current.push(untrackDeep(action));

    if (scheduledRef.current) return;
    scheduledRef.current = true;

    queueMicrotask(() => {
      scheduledRef.current = false;

      if (flushingRef.current) {
        // If we're already flushing, let the next microtask handle it.
        if (!scheduledRef.current) {
          scheduledRef.current = true;
          queueMicrotask(() => {
            scheduledRef.current = false;
            // next flush will happen naturally
          });
        }
        return;
      }

      const actions = queueRef.current;
      queueRef.current = [];

      if (actions.length === 0) return;

      flushingRef.current = true;
      try {
        if (actions.length === 1) {
            dispatch(actions[0] as any);
        } else {
            dispatch({ type: "__BATCH__", actions } as any);
        }
      } finally {
        flushingRef.current = false;
      }
    });
  }, [dispatch]);
};


const {
    Provider: FormProvider,
    useTrackedState: useFormState,
    useUpdate: useDispatch,
} = createContainer<IFormState, (action: FormStateActions) => any, { 
    name: IFormState["name"];
    _hid: IFormState["_hid"];
    layouts?: IFormState["layouts"];
    values: IValues;
    schema: ISchema;
    user: IUser;
    collaborationId?: string;
    formConfiguration?: Partial<IFormState["formConfiguration"]>;
}>((props) => {
    const { layouts, _hid, name, values, schema, user, collaborationId} = props;

    // Generate Form Schema with only fields appearing in the form
    let formSchema: ISchema = {};
    // Create only state for fields inside a form
    const mainLayout = layouts?.find(layout => layout.for === undefined);
    if (mainLayout) {
        for (const element of mainLayout.elements) {
            if (!element.element) continue;
            
            // look in schema if element is available
            for (const [fieldName, field] of Object.entries(schema)) {
                const elementHid = typeof element.element === "object" ? element.element._hid.toString() : element.element.toString();
                if (field._hid === elementHid) {
                    formSchema[fieldName] = field;
                }
            }
        }
    }

    if (!mainLayout) {
        formSchema = schema;
    }

    const formConfiguration: IFormState["formConfiguration"] = {
        ...{
            mode: FormValidationModes.create,
        },
        ...(props.formConfiguration ? props.formConfiguration : {}),
    }
    
    const state: IFormState = {
        layouts, 
        _hid, 
        name, 
        liveChanges: [],
        presence: [],
        collaborators: [],
        schema: formSchema,
        schemaComplete: schema,
        user,
        renderedFields: stateValueBuilder(formSchema, values, formConfiguration),
        initialValues: values,
        debug: false,
        collaborationId,
        formConfiguration,
    }
    
    const [formState, formDispatch] = React.useReducer(reducer, state);
    useNotifyOnChange(formState);
    return [formState, formDispatch];
});

export {
    FormProvider,
    useFormState,
    useFormDispatch,
    useFormOnChange
};
