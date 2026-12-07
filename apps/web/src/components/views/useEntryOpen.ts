import type { IMenu } from "herp-types";
import type React from "react";
import { useCallback, useMemo } from "react";
import { useSetAtom } from "jotai";
import { clearViewSelectionAtom, setViewSelectionAtom } from "./ViewContext";
import { useViewSelection, type ViewSelection } from "./viewSelection/useViewSelection";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import { canOpenInNewTab, isNewTabClick, preventMiddleScroll } from "../../app/tabs/newTabClick";

/**
 * @file How a card of a view opens, shared by kanban and planner (and later the calendar). A click
 * chooses the card, so the view shows it in its record rail. A second click lets it go. This works
 * only when the view has an edit form. In selection mode a click toggles the card instead, and a
 * double click selects and applies it. A Cmd/Ctrl click or a middle click opens the first item
 * action in a new tab, but not in selection mode. A view without an edit form can open the first
 * item action as a page on a click (`openWithoutForm`), the planner does that. A view can also let
 * a Cmd/Ctrl or middle click without a fitting item action open the record itself in a new tab
 * (`recordInNewTab`), the calendar does that.
 */

export interface IEntryOpenOptions {
    /** The form of the record rail. Without it a click chooses nothing. */
    editForm?: unknown;
    /** The actions of the card. The first one opens in a new tab. */
    itemActions?: ReadonlyArray<IMenu | undefined>;
    /** Without an edit form, a click opens the first item action as a page. Default false (kanban). */
    openWithoutForm?: boolean;
    /** Without an item action for a new tab, a Cmd/Ctrl or middle click opens the record in a new tab. Default false. */
    recordInNewTab?: boolean;
}

export interface IEntryOpen {
    /** The selection mode of the view. */
    selection: ViewSelection;
    /** The card is chosen or selected. */
    isSelected: boolean;
    /** A Cmd/Ctrl click or a middle click opens a new tab now. */
    newTabActive: boolean;
    /** The click handler of the card. It never lets the click reach the ground below the card. */
    onClick: (event: React.MouseEvent) => void;
    /** The middle click handler of the card. */
    onAuxClick: (event: React.MouseEvent) => void;
    /** Stops the browser's scroll on a middle press, when a new tab can open. */
    onMouseDown: (event: React.MouseEvent) => void;
}

/** The click logic of a card with the hid `hid`. The callbacks stay the same while the inputs stay. */
export function useEntryOpen(hid: string, options: IEntryOpenOptions): IEntryOpen {
    const { editForm, itemActions, openWithoutForm = false, recordInNewTab = false } = options;
    const selection = useViewSelection();
    const setSelection = useSetAtom(setViewSelectionAtom);
    const clearSelection = useSetAtom(clearViewSelectionAtom);
    const { openInNewTab, go, goToContent } = useTabNavigate();
    const isSelected = selection.isSelected(hid);
    const firstAction = itemActions?.[0];
    const actionInNewTab = !!firstAction && canOpenInNewTab(firstAction);
    const newTabActive = !selection.active && (actionInNewTab || recordInNewTab);

    const openFirstActionInNewTab = useCallback((event: React.MouseEvent): boolean => {
        if (!newTabActive || !isNewTabClick(event)) return false;
        event.stopPropagation();
        if (actionInNewTab && firstAction) openInNewTab(firstAction, { item: { _hid: hid } });
        else void goToContent(hid, { target: "newTab" });
        return true;
    }, [newTabActive, actionInNewTab, firstAction, openInNewTab, goToContent, hid]);

    // Normal mode: a click chooses the card (one at a time, a second click lets it go). Selection
    // mode: a click toggles the card, a double click selects and applies it.
    const choose = useCallback((detail: number) => {
        if (selection.onEntryClick(hid, detail)) return;
        // only the first click of a sequence acts, so a double click does not open and close
        if (detail > 1) return;
        if (!editForm) {
            if (openWithoutForm && firstAction) go(firstAction, { _hid: hid });
            return;
        }
        if (isSelected) clearSelection();
        else setSelection([hid]);
    }, [selection, hid, editForm, openWithoutForm, firstAction, go, isSelected, clearSelection, setSelection]);

    const onClick = useCallback((event: React.MouseEvent) => {
        event.stopPropagation();
        if (event.detail <= 1 && openFirstActionInNewTab(event)) return;
        choose(event.detail);
    }, [openFirstActionInNewTab, choose]);

    const onAuxClick = useCallback((event: React.MouseEvent) => {
        openFirstActionInNewTab(event);
    }, [openFirstActionInNewTab]);

    const onMouseDown = useCallback((event: React.MouseEvent) => {
        preventMiddleScroll(event, newTabActive);
    }, [newTabActive]);

    return useMemo(
        () => ({ selection, isSelected, newTabActive, onClick, onAuxClick, onMouseDown }),
        [selection, isSelected, newTabActive, onClick, onAuxClick, onMouseDown],
    );
}
