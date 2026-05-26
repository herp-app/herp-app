import { LayoutElementBridge } from '../layout/LayoutElementBridge';
import type { ILayoutElementMeta } from '../layout/LayoutFormInfoContext';
import FormErrorCounter from './FormErrorCounter';

const FORM_META: ILayoutElementMeta = { badge: <FormErrorCounter /> };
const toMeta = (): ILayoutElementMeta => FORM_META;

/** Form-side wrapper around the generic `LayoutElementBridge`. Publishes `<FormErrorCounter />` as
 *  the layout-container badge once. Each layout container that renders `meta.badge` instantiates the
 *  counter inside its own scope and computes its own error count. Mounted inside `FormProvider`. */
export default function FormLayoutMetaBridge() {
    return <LayoutElementBridge source={null} toMeta={toMeta} />;
}
