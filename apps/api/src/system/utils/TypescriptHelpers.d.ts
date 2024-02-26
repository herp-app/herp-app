/**
 * Manages system configurations. These are neccessary to ensure system functionalities 
 * for example user authentication and rbac (role based access controll).
 * 
 * The objects are defined by ISystemConfiguration with two properties. See more in ISysemConfiguration
 */

export type DeepPartial<T> = T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;