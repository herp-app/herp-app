/**
 * Breaks circular dependency: FieldEnumeration → ListService → ListSchema → Schema → fields/index → FieldEnumeration
 *
 * ListService registers itself here after construction.
 * FieldEnumeration reads from here at constructor time (synchronous access).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let _instance: any = null;

export function registerListService(instance: unknown): void {
    _instance = instance;
}

export function getListServiceInstance(): any {
    if (!_instance) {
        throw new Error('ListService not initialized. Ensure ListService.getInstance().init() has run before fields with options.itemsSource are constructed.');
    }
    return _instance;
}
