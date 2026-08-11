export type DeepPartial<T> = T extends Function ? T : (T extends object ? { [P in keyof T]?: DeepPartial<T[P]>; } : T);

export function priceRound(price: number): number {
    return Math.ceil(price * 100) / 100;
}