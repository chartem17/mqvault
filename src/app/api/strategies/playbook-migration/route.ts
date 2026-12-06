import { NextResponse } from "next/server";
import { writeGuard } from "@/lib/billing/server";
import { resolveUser, type UserContext } from "@/lib/auth/current-user";
import { sanitizePlaybook } from "@/lib/playbook/config";
import { isRecord, StrategyInputError, STRATEGY_UUID, toStrategyProfile, type StoredStrategy } from "@/lib/strategy-control/strategy-storage";
import { applyConflictChoices, migratePlaybookToStrategy, parseConflictChoices, type ConflictChoices } from "@/lib/strategy-control/trading-system";

export const dynamic = "force-dynamic";

/**
 * Moving the old Playbook into the account strategies (ADR 0033, step 3).
 * GET → what would change in every strategy without trading-system settings yet, with conflicts.
 * POST { choices: { [strategyId]: { maxTradesPerDay: "strategy" | "playbook", … } } } → writes it.
 * `preferences.playbook` is left as it is: it is removed only after the owner confirms.
 */
function json(body: Record<string, unknown>, status = 200) { return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } }); }

async function load(context: UserContext) {
  const [{ data: user, error: userError }, { data: rows, error }] = await Promise.all([
    context.db.from("app_users").select("preferences").eq("id", context.ownerId).maybeSingle(),
    context.db.from("strategy_rules").select("*").eq("user_id", context.ownerId).order("created_at", { ascending: true }).limit(1000),
  ]);
  if (userError || error) throw new Error("Could not load the Playbook or the strategies");
  const preferences = isRecord(user?.preferences) ? user.preferences : {};
  const hasPlaybook = isRecord(preferences.playbook);
  const playbook = sanitizePlaybook(preferences.playbook);
  const pending = ((rows ?? []) as StoredStrategy[]).map(row => ({ row, profile: toStrategyProfile(row) })).filter(item => !item.profile.system);
  return { hasPlaybook, playbook, pending };
}

export async function GET(request: Request) {
  try {
    const context = await resolveUser(request);
    if (context instanceof Response) return context;
    const { hasPlaybook, playbook, pending } = await load(context);
    const strategies = pending.map(({ row, profile }) => {
      const migration = migratePlaybookToStrategy(playbook, profile);
      return { id: row.id, accountId: row.account_id, name: row.name, conflicts: migration.conflicts, clamped: migration.clamped };
    });
    return json({ hasPlaybook, playbook, strategies });
  } catch (error) {
    console.error("GET /api/strategies/playbook-migration", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "Could not prepare the move" }, 500);
  }
}

export async function POST(request: Request) {
  try {
    const context = await resolveUser(request);
    if (context instanceof Response) return context;
    const billing = await writeGuard(context);
    if (billing) return billing;
    const text = await request.text();
    if (text.length > 16384) return json({ error: "Payload is too large" }, 400);
    let body: unknown;
    try { body = JSON.parse(text || "{}"); } catch { return json({ error: "Invalid JSON body" }, 400); }
    if (!isRecord(body)) return json({ error: "Invalid body" }, 400);
    const rawChoices = body.choices === undefined ? {} : body.choices;
    if (!isRecord(rawChoices)) return json({ error: "Invalid choices" }, 400);
    const choices = new Map<string, ConflictChoices>();
    for (const [id, value] of Object.entries(rawChoices)) {
      const parsed = parseConflictChoices(value);
      if (!STRATEGY_UUID.test(id) || !parsed) return json({ error: "Invalid choices" }, 400);
      choices.set(id, parsed);
    }

    const { playbook, pending } = await load(context);
    let moved = 0;
    for (const { row, profile } of pending) {
      const migration = migratePlaybookToStrategy(playbook, profile);
      const rules = applyConflictChoices(migration, choices.get(row.id) ?? {});
      const definition = { ...(isRecord(row.definition) ? row.definition : {}), rules, system: migration.system };
      toStrategyProfile({ ...row, definition }); // the stored shape must stay valid
      // `.is("definition->system", null)`: a strategy the user moved meanwhile is not overwritten.
      const { data, error } = await context.db.from("strategy_rules").update({ definition, updated_at: new Date().toISOString() })
        .eq("id", row.id).eq("user_id", context.ownerId).is("definition->system", null).select("id");
      if (error) return json({ error: "Could not save the strategies", moved }, 500);
      moved += data?.length ?? 0;
    }
    return json({ moved });
  } catch (error) {
    if (error instanceof StrategyInputError) return json({ error: error.message }, 400);
    console.error("POST /api/strategies/playbook-migration", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "Could not move the Playbook" }, 500);
  }
}
