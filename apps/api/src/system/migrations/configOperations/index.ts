export { createEntity, renameEntity, removeEntityChangeKind, renameEntityChangeKind } from './entityOperations.js';
export { ensureFieldInEntity, addField, renameField, changeFieldType, setDefault, fieldInEntityChangeKind, removeFieldChangeKind, renameFieldChangeKind } from './fieldOperations.js';
export type { ConfigOperationContext } from './types.js';

/**
 * @file What ConfigMigrationAdapter runs and asks by name: the entity and field instructions, and
 * the retry detectors of docking a field and of removing or renaming an entity or a field. The
 * writers no descriptor's key rules can state (bundle, entity, field and translation) are reached
 * by their descriptors as hooks, straight from their operation files; every other config type is
 * written by the generic operations of configTypes/configTypeOperations.
 */
