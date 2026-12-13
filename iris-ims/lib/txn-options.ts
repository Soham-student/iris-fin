import type { Q } from "./db";
import type { TxnOptions } from "@/components/txn-dialog";
import { options, lookups } from "./queries";

export async function txnOptions(q: Q, me: { id: string; full_name: string }, finance: boolean): Promise<TxnOptions> {
  return {
    members: await options.members(q), purchases: await options.purchases(q), funds: await options.funds(q), claims: await options.claims(q),
    methods: (await lookups(q)).methods, me: [me.id, me.full_name], finance,
  };
}
