import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface PublishedChapter {
  id: string;
  name: string;
  district: string;
}

// A single shared query for the navbar and chapter directory.
// Both consumers exclude archived schools and use the same ordering.
export const usePublishedChapters = () =>
  useQuery({
    queryKey: ["public", "published-chapters"],
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<PublishedChapter[]> => {
      const { data: schools, error } = await supabase
        .from("schools")
        .select("id, name, district, display_order, profiles!profiles_school_id_fkey!inner(id)")
        .eq("archived", false)
        .eq("profiles.status", "published")
        .order("display_order")
        .order("name")
        .order("id");
      if (error) throw error;
      return (schools ?? []).map(({ id, name, district }) => ({ id, name, district }));
    },
  });
