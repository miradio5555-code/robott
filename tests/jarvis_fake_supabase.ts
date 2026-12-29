// Поддельный supabase-js для tests/jarvis_test.ts: отдаёт заданные заказы и расходы, наружу ничего не шлёт.
// deno-lint-ignore-file no-explicit-any
export const fake: any = { orders: [], expenses: [], role: "owner", plan: "vip", cabinet: null };
function builder(table: string) {
  let range: [number, number] | null = null;
  const result = () => {
    if (table === "orders") return { data: range ? fake.orders.slice(range[0], range[1] + 1) : fake.orders, error: null };
    if (table === "expenses") return fake.role === "owner" ? { data: fake.expenses, error: null } : { data: null, error: { message: "denied" } };
    return { data: [], error: null };
  };
  const p: any = new Proxy(function () {}, { get(_t, prop) {
    if (prop === "then") return (ok: any, bad: any) => Promise.resolve(result()).then(ok, bad);
    if (prop === "range") return (a: number, b: number) => { range = [a, b]; return p; };
    if (prop === "maybeSingle") return () => Promise.resolve({ error: null, data: table === "workspace_members" ? { role: fake.role }
      : table === "workspaces" ? { plan: fake.plan, plan_until: null } : { workspace_id: "w" } });
    return () => p;
  } });
  return p;
}
export function createClient() {
  return { from: builder, auth: { getUser: () => Promise.resolve({ data: { user: { id: "u1" } } }) },
    rpc: (name: string) => Promise.resolve({ data: name === "is_admin" ? false : fake.cabinet, error: null }) };
}
