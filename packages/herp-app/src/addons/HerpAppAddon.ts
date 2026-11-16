import type HerpApp from "../HerpApp.js";

/**
 * @file Base class of an addon.
 * An addon extends an app in `register`, for example with a UI.
 */


export default class HerpAppAddon {


    public async register(app: HerpApp<any>, options: any) {

    }
}