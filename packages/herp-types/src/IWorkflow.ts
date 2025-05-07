import { IValues } from "./general";

export interface IWorkflow extends IValues {
    type: 'workflow';
    bundle: string;
    name: string;
    label: string;
    description?: string;
    timeout?: number;
    runAsUser?: string;
    scope: Array<INodeConfiguration>;
}