import { IValues } from "../../app/IApp";

export default interface IUser extends IValues {
        _hid: string;
        realName: string;
        username: string;
        email: string;
        password: string;
        language: string;
        roles: Array<string>;
        avatar?: string;
    }