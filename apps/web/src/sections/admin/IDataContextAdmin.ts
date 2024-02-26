import { IValues } from "../../app/IApp";
import { IEntity } from "../../components/forms/IForm";

export default interface IDataContextAdmin extends IValues{
   entity?: IEntity; 
}