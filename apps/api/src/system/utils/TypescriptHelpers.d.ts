/**
 * Manages system configurations. These are neccessary to ensure system functionalities 
 * for example user authentication and rbac (role based access controll).
 * 
 * The objects are defined by ISystemConfiguration with two properties. See more in ISysemConfiguration
 */

export type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;

// Generic utility type to override specific keys
export type OverrideKeys<T extends IValues, Overrides extends Partial<Record<keyof T, any>>> = MakeHidOptional<{
    [K in keyof T]: K extends keyof Overrides ? Overrides[K] : T[K];
}>;

// Transformer utility type. Key-remapped instead of Omit: Omit over a type
// with the IValues string index signature collapses every named property to
// the index signature type (unknown), silently destroying the override.
export type MakeHidOptional<T extends IValues> = {
    [K in keyof T as K extends '_hid' ? never : K]: T[K];
  } & {
    _hid?: T['_hid']; // Explicitly add _hid as optional
  };