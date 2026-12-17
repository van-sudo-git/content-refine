import { supabase } from "@/integrations/supabase/client";

export interface ProfileCredit {
  id?: string;
  club_role_id: string | null;
  contributor_name: string;
  contribution_type: "journalist" | "artist" | "photographer" | "pr";
}

// Insert replacements before removing old credits so a failed insert loses nothing.
export async function saveProfileCredits(profileId: string, before: ProfileCredit[], after: ProfileCredit[]) {
  const same = (a: ProfileCredit, b: ProfileCredit) =>
    a.contribution_type === b.contribution_type && a.contributor_name === b.contributor_name && a.club_role_id === b.club_role_id;
  const additions = after.filter(credit => !before.some(old => same(old, credit)));
  if (additions.length) {
    const { error } = await supabase.from("profile_contributors").upsert(
      additions.map(({ id: _id, ...credit }) => ({ ...credit, profile_id: profileId })),
      { onConflict: "profile_id,contribution_type,contributor_name" },
    );
    if (error) throw error;
  }
  // Upsert may reuse the same row when a membership changes but its name stays the same.
  const removedIds = before.filter(old => old.id && !after.some(credit =>
    old.contribution_type === credit.contribution_type && old.contributor_name === credit.contributor_name,
  )).map(old => old.id!);
  if (removedIds.length) {
    const { error } = await supabase.from("profile_contributors").delete().eq("profile_id", profileId).in("id", removedIds);
    if (error) throw error;
  }
}