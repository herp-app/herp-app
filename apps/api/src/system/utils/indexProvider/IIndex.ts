export interface IIndex {
    name: string;
    value: number;
}

export interface IIndexStore { [key: string]: IIndex; }