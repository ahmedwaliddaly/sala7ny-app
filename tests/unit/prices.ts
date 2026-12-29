import { buildSeed } from '../../src/lib/store/seed';

const { prices } = buildSeed();
/** The price that a customer sees in the demo, which every booking has to name. */
export const priceSeen = (service: string, model: number) => prices.find((p) => p.package_id === service && p.car_model_id === model)!.price_egp;
