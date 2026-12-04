import * as React from "react";
import type { StepDirection, TimeValueKind } from "../../utils/timeValue";

/**
 * @file The value logic shared by TimeField and DateTimePicker, on top of React Aria's segments.
 * React Aria gets the `draft`: what the segments show. The caller gets the reported value: the draft
 * rounded to the minute step and held between min and max, never a half-typed value (a short year)
 * and never the same value twice. While typing, the segments keep what was typed ("38"), the caller
 * already has the rounded value ("45"). Any other change (calendar, arrow keys, a new value from
 * outside) shows the reported value at once. Leaving the field shows the reported value again, also
 * when a segment of a stored value was cleared. The arrow keys move from step to step: the hook only
 * reads which key React Aria just handled and where, the stepping itself stays React Aria's. Works
 * controlled (`value`) and uncontrolled (`defaultValue`). Internal, not exported from the package.
 */

export interface TimeDraftOptions<T> {
    kind: TimeValueKind<T>;
    value: string | null | undefined;
    defaultValue: string | null | undefined;
    onValueChange: ((value: string | null) => void) | undefined;
    minuteStep: number | undefined;
    min: string | undefined;
    max: string | undefined;
}

export interface TimeDraft<T> {
    /** The value for React Aria (what the segments show). */
    draft: T | null;
    /** The reported value (controlled: from `value`). */
    current: T | null;
    /** Changes on a reset that React Aria needs a remount for (a cleared segment). */
    resetKey: number;
    /** React Aria's onChange. */
    onChange: (next: T | null) => void;
    /** React Aria's onFocusChange, with the field's root to look for cleared segments. */
    onFocusChange: (focused: boolean, root: HTMLElement | null) => void;
    /** Goes on the root: notes the key React Aria is about to handle on a segment. */
    onKeyDownCapture: (event: React.KeyboardEvent) => void;
    /** Goes on the root: notes if the focus is on a segment or outside (the calendar). */
    onFocusCapture: (event: React.FocusEvent) => void;
}

export function useTimeDraft<T>(options: TimeDraftOptions<T>): TimeDraft<T> {
    const { kind, value, defaultValue, onValueChange, minuteStep = 1, min, max } = options;
    const controlled = value !== undefined;
    const external = React.useMemo(() => (value !== undefined ? kind.parse(value) : null), [kind, value]);
    const [own, setOwn] = React.useState<T | null>(() => kind.parse(defaultValue));
    const current = controlled ? external : own;
    const minValue = React.useMemo(() => kind.parse(min), [kind, min]);
    const maxValue = React.useMemo(() => kind.parse(max), [kind, max]);
    const lastKey = React.useRef<string | null>(null);
    // False while the focus is outside the segments (the calendar). Then a change is no typing.
    const onSegment = React.useRef(true);
    // The value reported for what was just typed. Only for it the segments keep the typed draft.
    const typedFor = React.useRef<T | null>(null);
    const [resetKey, setResetKey] = React.useState(0);

    const same = React.useCallback(
        (a: T | null, b: T | null) => (a === null || b === null ? a === b : kind.same(a, b)),
        [kind],
    );
    const normalize = React.useCallback(
        (next: T, direction: StepDirection) => kind.normalize(next, { step: minuteStep, direction, min: minValue, max: maxValue }),
        [kind, minuteStep, minValue, maxValue],
    );

    const [draft, setDraft] = React.useState<T | null>(current);
    // A new reported value replaces the draft, unless the field reported it itself for what was just typed.
    React.useEffect(() => {
        setDraft((shown) => {
            if (same(shown, current)) {
                return shown;
            }
            const typed = typedFor.current;
            if (shown !== null && current !== null && typed !== null && kind.same(typed, current) && !kind.isHalfTyped(shown)) {
                return shown;
            }
            return current;
        });
    }, [current, kind, same]);

    const report = (next: T | null) => {
        if (!controlled) {
            setOwn(next);
        }
        if (!same(next, current)) {
            onValueChange?.(next === null ? null : kind.format(next));
        }
    };

    const onChange = (next: T | null) => {
        const key = lastKey.current;
        lastKey.current = null;
        if (next === null) {
            setDraft(null);
            report(null);
            return;
        }
        if (kind.isHalfTyped(next)) {
            setDraft(next);
            return;
        }
        // Only an arrow key on the minutes steps. Typing and the calendar round to the nearest step.
        // A key left over from before (an arrow on the hours, then a click) moves no minute, so it does not count.
        const minuteMoved = draft !== null && minuteOf(kind, draft) !== minuteOf(kind, next);
        const direction: StepDirection = minuteMoved && key === "ArrowUp" ? "up" : minuteMoved && key === "ArrowDown" ? "down" : "nearest";
        const normalized = normalize(next, direction);
        // Only typing stays as typed ("38") until the field is left. The calendar and the step keys show the reported value.
        const typed = direction === "nearest" && onSegment.current && !(key !== null && STEP_KEYS.has(key));
        typedFor.current = typed ? normalized : null;
        setDraft(typed ? next : normalized);
        report(normalized);
    };

    const onFocusChange = (focused: boolean, root: HTMLElement | null) => {
        if (focused) {
            return;
        }
        typedFor.current = null;
        // React Aria keeps a cleared segment while the value stays the same: only a remount shows it again.
        const cleared = current !== null && root?.querySelector("[role=spinbutton][data-placeholder]") != null;
        if (cleared || !same(draft, current)) {
            setDraft(current);
        }
        if (cleared) {
            setResetKey((count) => count + 1);
        }
    };

    return {
        draft,
        current,
        resetKey,
        onChange,
        onFocusChange,
        onKeyDownCapture: (event) => {
            lastKey.current = event.key;
        },
        onFocusCapture: (event) => {
            // The calendar popup's focus also comes here (React bubbles through the portal).
            onSegment.current = isSegment(event.target);
        },
    };
}

/** The keys React Aria moves a segment with. They are no typing. */
const STEP_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"]);

function isSegment(target: EventTarget): boolean {
    return target instanceof Element && target.getAttribute("role") === "spinbutton";
}

/** The minute of a value, read through its text so the hook needs no knowledge of the value type. */
function minuteOf<T>(kind: TimeValueKind<T>, value: T): string {
    return kind.format(value).slice(-2);
}
