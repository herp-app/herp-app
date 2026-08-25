import type { IList } from "herp-types";
import units from "./units.js";
import currencies from "./currencies.js";
import countries from "./countries.js";
import languages from "./languages.js";
import timezones from "./timezones.js";

/**
 * Register every core-seeded list here — one file per list. Seeds are loaded
 * on boot by {@link ListService.init} BEFORE any yml `list` configuration and
 * are protected: admin configs can add items and deactivate seeded ones, never
 * redefine them.
 */
export default function seedLists(): Array<IList> {
    return [units(), currencies(), countries(), languages(), timezones()];
}
