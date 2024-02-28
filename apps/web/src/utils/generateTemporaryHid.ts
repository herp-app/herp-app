import { capitalizeFirstLetter } from "./helper";


/**
 * this generates a fake hid to handle id's without asking the backend. The hid's will then be replaced from the backend. This hid has also no valid data and is only for temporary use.
 * @param type 
 * @returns 
 */
export default function generateTemporaryHid (type: string) {
    return "Tmp" + capitalizeFirstLetter(type) + "." + Math.floor(new Date().getTime() / 1000);
}