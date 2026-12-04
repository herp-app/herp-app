import type { ISchema } from "herp-types";

/**
 * @file The schema of a configuration type without the key `feature`, for the forms that render
 * every field of such a schema. `feature` names the feature of its bundle a document belongs to.
 * A delivery or a hand edit of the yml sets it, so these forms show no input for it. A save never
 * changes it: the field is protected, and an update keeps the stored value. That also holds for a
 * designer that sends the value it holds back, like the menu designer with a whole menu or persona.
 */

/**
 * Returns a copy of `schema` without the field `feature`. The copy is shallow and always a new
 * object: the fields are the same objects, the schema handed in is not changed, and the caller
 * may delete more keys from the result. Only the key of the document goes, a sub field with that
 * name stays.
 *
 * A caller that opens its Form without values must build the copy once per loaded schema (useMemo)
 * and hand the Form that one object over its renders. Such a Form takes its start values from the
 * schema. With a new schema object on every render it clears its values in the data context and
 * publishes its start values again each time. A Form that gets values publishes those, so the
 * sidebars of the menu designer call this on every render.
 */
export default function schemaWithoutFeature(schema: ISchema): ISchema {
    const copy: ISchema = { ...schema };
    delete copy.feature;
    return copy;
}
