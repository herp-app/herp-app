// Ambient augmentation of vitest's assertion interface with the
// @testing-library/jest-dom matchers used across the test suite.
//
// The installed @testing-library/jest-dom (v5.x) ships no TypeScript
// declarations, so its matchers (`toBeInTheDocument`, `toHaveTextContent`,
// …) are extended onto `expect` at runtime (via the import in setupTests)
// but are invisible to the type checker. Declaring them here keeps the
// specs type-safe without pulling in an extra @types dependency.
import 'vitest';

interface JestDomMatchers<R = unknown> {
    toBeInTheDocument(): R;
    toBeVisible(): R;
    toBeEmptyDOMElement(): R;
    toBeDisabled(): R;
    toBeEnabled(): R;
    toBeChecked(): R;
    toBeRequired(): R;
    toHaveTextContent(text: string | RegExp): R;
    toHaveValue(value?: string | string[] | number | null): R;
    toHaveClass(...classNames: Array<string | RegExp>): R;
    toHaveAttribute(attr: string, value?: unknown): R;
    toHaveFocus(): R;
    toContainElement(element: HTMLElement | null): R;
    toHaveStyle(css: string | Record<string, unknown>): R;
}

declare module 'vitest' {
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface Assertion<T = any> extends JestDomMatchers<T> {}
    // eslint-disable-next-line @typescript-eslint/no-empty-object-type
    interface AsymmetricMatchersContaining extends JestDomMatchers {}
}
