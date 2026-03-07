import type { IField, IFieldDocument, IFieldTypeInformation, IForm, ILayout } from 'herp-types';
import React, { useCallback } from 'react';
import { createContainer } from 'react-tracked';
import {produce} from "immer";
import { getHid, isOfType, untrackDeep } from '../../../../utils/helper';

export interface IFormDesignerFieldConfiguration<F extends IField = IField> {
    configuration: F;
    region: string;
    layoutHid: string;
    id: string;
    isNew?: boolean;
    isReused?: boolean;
    parent: string;
}

export interface IFormDesignerLayout extends ILayout {
    for?: string;
}

interface IFormDesignerState {
    elements: IFormDesignerFieldConfiguration[],
    layouts: IFormDesignerLayout[],
    editFieldById?: string;
    fieldTypes: IFieldTypeInformation[];
    formConfiguration: IForm;
    deletedFieldNames: string[];
    designerMode: "fields" | "layout";
}

// Some context actions not needed for collaboration
export type FormDesignerActions = {
    type: "FORM_CONFIGURATION_SET";
    formConfiguration: Partial<IForm>;
} | {
    type: "ELEMENT_SET";
    element: IFormDesignerFieldConfiguration;
} | {
    type: "ELEMENT_UPDATE";
    id: IFormDesignerFieldConfiguration["id"];
    element: Partial<IFormDesignerFieldConfiguration>;
} | {
    type: "ELEMENT_CONFIGURATION_SET";
    id: string;
    configuration: IFormDesignerFieldConfiguration["configuration"];
} | {
    type: "ELEMENT_CONFIGURATION_UPDATE";
    id: string;
    configuration: Partial<IFormDesignerFieldConfiguration["configuration"]>;
} | {
    type: "LAYOUT_SET";
    layout: IFormDesignerLayout;
} | {
    type: "ELEMENT_DELETE";
    id: string;
} | {
    type: "ELEMENT_REORDER";
    id: string;
    targetId: string;
    position: "before" | "after";
} | {
    type: "EDIT_FIELD";
    id: string;
} | {
    type: "CLOSE_EDIT_FIELD";
} | {
    type: "SET_DESIGNER_MODE";
    mode: "fields" | "layout";
};


 /**
 * This handles the parent elements data depending on fieldType
 */
 const resolveElementWithParent = (elements: IFormDesignerState["elements"]) => {
    // go to each field and prove consistency
    for (let element of elements) {
        if (isOfType<IFieldDocument>(element.configuration, "fieldType", "document")) {
            const elementHid = element.configuration._hid.toString();
            const allChildrenFields = elements.filter(elem => elem.parent === element.id || elem.parent === elementHid);
            // Only update fields if children were found, to avoid wiping existing fields
            // when parent references haven't been resolved yet
            if (allChildrenFields.length > 0) {
                let fields: IFieldDocument["fields"] = {};
                for (const subField of allChildrenFields) {
                    fields[subField.configuration.name] = subField.configuration;
                }
                element.configuration.fields = fields;
            }
        }
    }
}


const reducer = (state: IFormDesignerState , action: FormDesignerActions) => {
    const newState = produce<IFormDesignerState>(state, draftState=> {

        switch (action.type) {
            case "FORM_CONFIGURATION_SET":
                const { entity: _ignoredEntity, layouts: _ignoredLayouts, ...safeFormConfig } = action.formConfiguration as any;
                draftState.formConfiguration = {
                    ...draftState.formConfiguration,
                    ...safeFormConfig,
                }
                break;
            case "ELEMENT_SET":
                const elementSetIndex = draftState.elements.findIndex(item => item.id === action.element.id);
                if (elementSetIndex >= 0) {
                    draftState.elements[elementSetIndex] = action.element;
                } else {
                    draftState.elements.push(action.element);
                }
                resolveElementWithParent(draftState.elements);
                break;
            case "ELEMENT_UPDATE":
                const elementUpdateIndex = draftState.elements.findIndex(item => item.id === action.id);
                if (elementUpdateIndex >= 0) {
                    draftState.elements[elementUpdateIndex] = {
                        ...draftState.elements[elementUpdateIndex],
                        ...action.element,
                    }

                    resolveElementWithParent(draftState.elements);
                }
                break;
            case "ELEMENT_CONFIGURATION_SET":
                let elementToSetConfiguration = draftState.elements.find(elem => elem.id === action.id);
                if (elementToSetConfiguration) {
                    elementToSetConfiguration.configuration = {
                        ...action.configuration,
                        _hid: elementToSetConfiguration.configuration._hid,
                    };
                    resolveElementWithParent(draftState.elements);
                }
                break;
            case "ELEMENT_CONFIGURATION_UPDATE":
                let elementToUpdateConfiguration = draftState.elements.find(elem => elem.id === action.id);
                if (elementToUpdateConfiguration) {
                    elementToUpdateConfiguration.configuration = {
                        ...elementToUpdateConfiguration.configuration,
                        ...action.configuration,
                        _hid: elementToUpdateConfiguration.configuration._hid,
                    };
                    resolveElementWithParent(draftState.elements);
                }
                break;
            case "ELEMENT_DELETE":
                const deleteIndex = draftState.elements.findIndex(item => item.id === action.id);
                if (deleteIndex >= 0) {
                    const elementToDelete = draftState.elements[deleteIndex];
                    // Track deleted field name for entity update (only non-new root-level fields)
                    if (!elementToDelete.isNew) {
                        draftState.deletedFieldNames.push(elementToDelete.configuration.name);
                    }
                    // Remove deleted sub-field from parent document's fields
                    if (elementToDelete.parent) {
                        const parentElement = draftState.elements.find(
                            elem => elem.id === elementToDelete.parent || elem.configuration._hid.toString() === elementToDelete.parent
                        );
                        if (parentElement && isOfType<IFieldDocument>(parentElement.configuration, "fieldType", "document")) {
                            const { [elementToDelete.configuration.name]: _, ...remainingFields } = parentElement.configuration.fields || {};
                            parentElement.configuration.fields = remainingFields;
                        }
                    }
                    // Remove element and its children (for document/block fields)
                    draftState.elements = draftState.elements.filter(
                        elem => elem.id !== action.id && elem.parent !== elementToDelete.id
                    );
                    resolveElementWithParent(draftState.elements);
                }
                // Close edit sidebar if the deleted field was being edited
                if (draftState.editFieldById === action.id) {
                    delete draftState.editFieldById;
                }
                break;
            case "EDIT_FIELD":
                draftState.editFieldById = action.id;
                break;
            case "CLOSE_EDIT_FIELD":
                draftState.editFieldById = undefined;
                break;
            case "ELEMENT_REORDER":
                const dragIdx = draftState.elements.findIndex(e => e.id === action.id);
                const targetIdx = draftState.elements.findIndex(e => e.id === action.targetId);
                if (dragIdx >= 0 && targetIdx >= 0) {
                    const [moved] = draftState.elements.splice(dragIdx, 1);
                    const insertIdx = draftState.elements.findIndex(e => e.id === action.targetId);
                    draftState.elements.splice(
                        action.position === "before" ? insertIdx : insertIdx + 1,
                        0,
                        moved
                    );
                }
                break;
            case "LAYOUT_SET":
                const existingLayoutIndex = draftState.layouts.findIndex(layout => layout._hid === action.layout._hid);
                if (existingLayoutIndex >= 0) {
                    draftState.layouts[existingLayoutIndex] = action.layout;
                }
                if (existingLayoutIndex < 0) {
                    draftState.layouts.push(action.layout);
                }
                break;
            case "SET_DESIGNER_MODE":
                draftState.designerMode = action.mode;
                break;

        }
    });
    
    return newState;
};



const {
    Provider: FormDesignerProvider,
    useTrackedState: useFormDesignerState,
    useUpdate: useDispatch,
} = createContainer<IFormDesignerState, (action: FormDesignerActions) => any, { 
    elements?: IFormDesignerFieldConfiguration[];
    fieldTypes: IFieldTypeInformation[];
    formConfiguration: IForm;
}>((props) => {
    const { elements, fieldTypes, formConfiguration } = props;
    
    const initialState: IFormDesignerState = {
        elements: elements ? elements : [],
        layouts: formConfiguration.layouts
            ? formConfiguration.layouts.map(layout => ({
                ...layout.layout,
                for: layout.for ? getHid(layout.for).toString() : undefined,
            }))
            : [],
        fieldTypes,
        formConfiguration,
        deletedFieldNames: [],
        designerMode: "fields",
    }

    return React.useReducer(reducer, initialState);
});

const useFormDesignerDispatch = () => {
    const dispatch = useDispatch();
    return useCallback((action: FormDesignerActions) => {
      const untrackedAction = untrackDeep(action);
      dispatch(untrackedAction);
    }, [dispatch]);
  };

export {
    FormDesignerProvider,
    useFormDesignerState,
    useFormDesignerDispatch,
    reducer as formDesignerReducer,
}