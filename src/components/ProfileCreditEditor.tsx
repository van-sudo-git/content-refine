import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ProfileCredit } from "@/lib/profileCredits";

interface Props {
  schoolId: string | null;
  profileId?: string;
  value: ProfileCredit[] | null;
  onLoad: (credits: ProfileCredit[]) => void;
  onChange: (credits: ProfileCredit[]) => void;
}

export default function ProfileCreditEditor({ schoolId, profileId, value, onLoad, onChange }: Props) {
  const { data, isPending, error } = useQuery({
    queryKey: ["profile-credit-editor", schoolId, profileId],
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const members: { id: string; name: string | null; role: string }[] = [];
      for (let offset = 0; ; ) {
        const { data: rows, error } = await supabase.from("club_roles")
          .select("id, name, role").eq("school_id", schoolId!)
          .in("role", ["journalist", "artist"]).order("id").range(offset, offset + 99);
        if (error) throw error;
        if (!rows?.length) break;
        members.push(...rows);
        offset += rows.length;
      }
      const credits: ProfileCredit[] = [];
      if (profileId) {
        for (let offset = 0; ; ) {
          const { data: rows, error } = await supabase.from("profile_contributors")
            .select("id, club_role_id, contributor_name, contribution_type")
            .eq("profile_id", profileId).order("id").range(offset, offset + 99);
          if (error) throw error;
          if (!rows?.length) break;
          credits.push(...rows);
          offset += rows.length;
        }
      }
      return { members, credits };
    },
    enabled: Boolean(schoolId),
  });

  useEffect(() => {
    if (data) onLoad(data.credits);
  }, [data, onLoad]);

  return <section className="border-t border-border pt-5 space-y-4">
    <div>
      <h4 className="text-sm font-semibold">Profile credits</h4>
      <p className="text-xs text-muted-foreground">Credit the people who wrote the story and created the artwork, regardless of who uploads it. Leave unchecked for no credit.</p>
    </div>
    {isPending && <p className="text-sm text-muted-foreground">Loading profile credits…</p>}
    {error && <p role="alert" className="text-sm text-destructive">Could not load profile credits. Reopen the profile to try again.</p>}
    {data && value && <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      {(["journalist", "artist"] as const).map(role => {
        const options: ProfileCredit[] = data.members.filter(member => member.role === role && member.name?.trim()).map(member => ({ club_role_id: member.id, contributor_name: member.name!.trim(), contribution_type: role }));
        for (const credit of data.credits.filter(credit => credit.contribution_type === role)) {
          if (!options.some(option => option.club_role_id === credit.club_role_id && option.contributor_name === credit.contributor_name)) options.push(credit);
        }
        return <fieldset key={role} className="space-y-2">
          <legend className="text-sm font-medium">{role === "journalist" ? "Journalist" : "Artist"}</legend>
          {!options.length && <p className="text-xs text-muted-foreground">No named {role}s for this school. Add them in Club Members first.</p>}
          {options.map(option => {
            const matches = (credit: ProfileCredit) => credit.contribution_type === role && credit.club_role_id === option.club_role_id && credit.contributor_name === option.contributor_name;
            return <label key={`${option.club_role_id}-${option.contributor_name}`} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={value.some(matches)} onChange={event => onChange(event.target.checked ? [...value, option] : value.filter(credit => !matches(credit)))} />
              {option.contributor_name}
            </label>;
          })}
        </fieldset>;
      })}
    </div>}
  </section>;
}