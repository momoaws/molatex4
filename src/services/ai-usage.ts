import { supabase } from "@/integrations/supabase/client";
import { BUILTIN_DAILY_LIMIT } from "./ai";

/** The built-in AI resets its request allowance at midnight in the same zone as the database. */
export function berlinUsageDay(date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Europe/Berlin",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

/** Reads the signed-in person's remaining allowance without making a paid AI request. */
export async function builtinRequestsLeftToday(): Promise<number | null> {
  const { data: auth, error: authError } = await supabase.auth.getSession();
  if (authError) {
    console.error(`KI-Tageskontingent: ${authError.message}`);
    throw new Error("Das KI-Tageskontingent konnte nicht geladen werden.");
  }
  if (!auth.session) return null;

  const { data, error } = await supabase
    .from("ai_usage")
    .select("requests")
    .eq("user_id", auth.session.user.id)
    .eq("day", berlinUsageDay())
    .maybeSingle();
  if (error) {
    console.error(`KI-Tageskontingent: ${error.message}`);
    throw new Error("Das KI-Tageskontingent konnte nicht geladen werden.");
  }
  return Math.max(0, BUILTIN_DAILY_LIMIT - (data?.requests ?? 0));
}
