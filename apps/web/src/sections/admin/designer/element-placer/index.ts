// ── Core ─────────────────────────────────────────────────────────────
export {
    ElementPlacerProvider,
    useElementPlacerState,
    useElementPlacerDispatch,
    ElementPlacerStateContext,
    ElementPlacerDispatchContext,
    type IElementPlacerContextState,
    type IPlacedElement,
    type ElementPlacerAction,
    type ElementPath,
} from './ElementPlacerContext';

export {
    type IElementPlacerState,
    collectSlotIds,
    remapSlotAssignments,
    elementPlacerInnerReducer,
    elementPlacerHistoryReducer,
} from './elementPlacerReducer';

// ── UI Components ────────────────────────────────────────────────────
export { default as ElementPlacerUi, type ElementPlacerUiProps } from './ElementPlacerUi';
export { default as ElementPlacerCanvas, ElementPreviewContext, useSlotRenderer, type ElementPreviewRenderer } from './ElementPlacerCanvas';
export { default as ElementPlacerLeftSidebar, type ElementPlacerLeftSidebarProps } from './ElementPlacerLeftSidebar';
export { default as ElementPlacerRightSidebar, type ElementPlacerRightSidebarProps } from './ElementPlacerRightSidebar';

// ── DnD ──────────────────────────────────────────────────────────────
export { useElementPlacerDnd, type ElementPlacerDndConfig } from './useElementPlacerDnd';
