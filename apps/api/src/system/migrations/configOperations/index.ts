export { ensureBundle, removeBundle, bundleChangeKind } from './bundleOperations.js';
export { ensureEntity, createEntity, removeEntity, renameEntity, entityChangeKind, removeEntityChangeKind, renameEntityChangeKind } from './entityOperations.js';
export { ensureField, ensureFieldInEntity, addField, removeField, renameField, changeFieldType, setDefault, fieldChangeKind, fieldInEntityChangeKind, removeFieldChangeKind, renameFieldChangeKind } from './fieldOperations.js';
export { ensureTranslation, removeTranslation, translationChangeKind } from './translationOperations.js';
export type { ConfigOperationContext } from './types.js';

/**
 * @file The config writers that no descriptor's key rules can state: those of bundle, entity, field
 * and translation, which their descriptors reach as hooks, and the entity and field instructions
 * ConfigMigrationAdapter runs by name. Every other config type is written by the generic operations
 * of configTypes/configTypeOperations.
 */
