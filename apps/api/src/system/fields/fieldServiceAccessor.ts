/**
 * Breaks circular dependency: FieldDocument/FieldBlock → FieldService → fields/index → FieldDocument/FieldBlock
 *
 * FieldService registers itself here after construction.
 * FieldDocument and FieldBlock read from here at constructor time (synchronous access).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _instance: any = null;

export function registerFieldService(instance: unknown): void {
    _instance = instance;
}

export function getFieldServiceInstance(): any {
    if (!_instance) {
        throw new Error('FieldService not initialized. Ensure FieldService.getInstance() has been called before constructing FieldDocument/FieldBlock.');
    }
    return _instance;
}
