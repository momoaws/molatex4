import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

/**
 * The signed-in user, restored from the saved session on page load. `ready` turns true once the
 * saved session has been read, so the UI never flashes "signed out" for a signed-in visitor.
 */
export function useAuth(): { user: User | null; ready: boolean } {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      const next = session?.user ?? null;
      // Token refreshes keep the same person: keep the same object so nothing reloads.
      setUser((previous) => (previous?.id === next?.id ? previous : next));
      setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return { user, ready };
}
