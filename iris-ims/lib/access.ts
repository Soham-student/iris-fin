/** Mirrors ims.sees_all_purchases() in the database, which is what actually decides. Used to word and shape screens. */
export const seesAllPurchases = (can: (p: string) => boolean) =>
  ["finance.view", "purchases.manage", "purchases.approve", "inventory.manage"].some(can);
