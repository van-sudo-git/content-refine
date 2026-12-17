import { useState, useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { ArrowLeft, ArrowRight } from "lucide-react";
import Layout from "@/components/Layout";
import AnimatedSection from "@/components/AnimatedSection";
import AppreciateButton from "@/components/AppreciateButton";
import { supabase } from "@/integrations/supabase/client";
import { schoolToGallerySlug } from "@/lib/schoolGallery";
import { getProfileImageVariantUrl } from "@/lib/profileImageVariants";

import {
  DISPLAY_PORTRAIT_IMAGE_TYPES,
  DisplayPortraitKind,
  INTERIM_CAPTION,
  INTERIM_ILLUSTRATION_LABEL,
  resolveDisplayPortrait,
} from "@/lib/displayPortrait";

interface GalleryProfile {
  id: string;
  slug: string;
  name: string;
  role: string;
  department: string | null;
  nomination_id: string | null;
  created_at: string;
  portrait_url: string | null;
  portrait_kind: DisplayPortraitKind | null;
  artist_name: string | null;
  journalist_name: string | null;
}

interface GallerySchool {
  id: string;
  name: string;
  district: string;
}

const CONTRIBUTOR_TRACKING_STARTED = "2026-08-20T00:00:00Z";

const Gallery = () => {
  const { schoolSlug } = useParams<{ schoolSlug: string }>();
  const [school, setSchool] = useState<GallerySchool | null>(null);
  const [profiles, setProfiles] = useState<GalleryProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    const loadProfiles = async () => {
      if (!schoolSlug) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      // The database already has school ids. We only derive the readable
      // URL from the school name here, then use the real school id for data.
      const { data: schoolsData, error: schoolsError } = await supabase
        .from("schools")
        .select("id, name, district");

      if (schoolsError || !schoolsData) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      const matchedSchool = schoolsData.find(
        (item) => schoolToGallerySlug(item.name) === schoolSlug
      );

      if (!matchedSchool) {
        setNotFound(true);
        setLoading(false);
        return;
      }

      const typedSchool = matchedSchool as GallerySchool;
      setSchool(typedSchool);

      // This is the important multi-school boundary: only this school's
      // published profiles are allowed into this chapter gallery.
      const { data: profilesData } = await supabase
        .from("profiles")
        .select("id, slug, name, role, department, nomination_id, created_at, interim_portrait_mode")
        .eq("school_id", typedSchool.id)
        .eq("status", "published")
        .order("created_at", { ascending: true });

      if (!profilesData || profilesData.length === 0) {
        setProfiles([]);
        setLoading(false);
        return;
      }

      const typedProfiles = profilesData as (Omit<
        GalleryProfile,
        "portrait_url" | "portrait_kind" | "artist_name" | "journalist_name"
      > & { interim_portrait_mode: string })[];
      const profileIds = typedProfiles.map((p) => p.id);

      const [{ data: imagesData }, { data: contributorData }] = await Promise.all([
        supabase
          .from("profile_images")
          .select("profile_id, image_url, image_type, created_at")
          .in("profile_id", profileIds)
          .in("image_type", DISPLAY_PORTRAIT_IMAGE_TYPES),
        supabase
          .from("profile_contributors")
          .select("profile_id, contributor_name, contribution_type")
          .in("profile_id", profileIds)
          .in("contribution_type", ["artist", "journalist"]),
      ]);

      const imageMap = new Map<string, NonNullable<typeof imagesData>>();
      for (const img of imagesData ?? []) {
        if (!img.profile_id) continue;
        imageMap.set(img.profile_id, [...(imageMap.get(img.profile_id) ?? []), img]);
      }

      const artistMap = new Map<string, string[]>();
      const journalistMap = new Map<string, string[]>();
      if (contributorData) {
        for (const contributor of contributorData) {
          const creditMap = contributor.contribution_type === "journalist"
            ? journalistMap
            : artistMap;
          const existing = creditMap.get(contributor.profile_id) || [];
          if (!existing.includes(contributor.contributor_name)) {
            existing.push(contributor.contributor_name);
          }
          creditMap.set(contributor.profile_id, existing);
        }
      }

      setProfiles(
        typedProfiles.map(({ interim_portrait_mode, ...p }) => {
          // Original artwork first, then the chosen interim portrait, then the placeholder.
          const display = resolveDisplayPortrait(imageMap.get(p.id), interim_portrait_mode);
          const portraitUrl = display?.url ?? null;
          const hasOriginal = display?.kind === "original";
          const artistNames = artistMap.get(p.id);
          const journalistNames = journalistMap.get(p.id);

          return {
            ...p,
            portrait_url: portraitUrl,
            portrait_kind: display?.kind ?? null,
            journalist_name: journalistNames?.join(", ") || null,
            artist_name:
              artistNames && artistNames.length > 0
                ? artistNames.join(", ")
                : hasOriginal && p.created_at < CONTRIBUTOR_TRACKING_STARTED
                  ? "Evaan Ahlawat"
                  : null,
          };
        })
      );

      setLoading(false);
    };

    loadProfiles();
  }, [schoolSlug]);

  if (notFound) {
    return (
      <Layout>
        <section className="py-24 min-h-[70vh] flex items-center">
          <div className="container mx-auto px-6 text-center">
            <h1 className="font-display text-4xl text-foreground mb-4">
              Gallery Not Found
            </h1>
            <p className="text-muted-foreground mb-6">
              This school does not have a public gallery yet.
            </p>
            <Link to="/galleries" className="text-secondary hover:underline">
              Back to Galleries
            </Link>
          </div>
        </section>
      </Layout>
    );
  }

  const canonical = school
    ? `https://nowweseeyou.org/galleries/${schoolToGallerySlug(school.name)}`
    : "https://nowweseeyou.org/galleries";

  return (
    <Layout>
      <Helmet>
        <title>
          {school
            ? `${school.name} Gallery | Now We See You`
            : "Gallery | Now We See You"}
        </title>
        <meta
          name="description"
          content={
            school
              ? `Portraits and stories from the ${school.name} chapter of Now We See You.`
              : "Portraits and stories from Now We See You."
          }
        />
        <link rel="canonical" href={canonical} />
        <meta
          property="og:title"
          content={
            school
              ? `${school.name} Gallery — Now We See You`
              : "Gallery — Now We See You"
          }
        />
        <meta
          property="og:description"
          content={
            school
              ? `Meet the unsung heroes recognized by the ${school.name} chapter.`
              : "Meet the unsung heroes recognized by Now We See You."
          }
        />
        <meta property="og:url" content={canonical} />
        <meta property="og:type" content="website" />
        <script type="application/ld+json">
          {JSON.stringify({
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: school
              ? `${school.name} Gallery — Now We See You`
              : "Gallery — Now We See You",
            description: school
              ? `A collection of consent-based portraits and stories from ${school.name}.`
              : "A collection of consent-based portraits and stories.",
            url: canonical,
            isPartOf: {
              "@type": "WebSite",
              name: "Now We See You",
              url: "https://nowweseeyou.org",
            },
            hasPart: profiles.map((p) => ({
              "@type": "Person",
              name: p.name,
              jobTitle: p.role,
              url: `https://nowweseeyou.org/gallery/${p.slug}`,
              ...(p.portrait_url ? { image: p.portrait_url } : {}),
            })),
          })}
        </script>
      </Helmet>

      <section className="py-24">
        <div className="container mx-auto px-6">
          <Link
            to="/galleries"
            className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors mb-10"
          >
            <ArrowLeft size={16} /> All Galleries
          </Link>

          <AnimatedSection>
            <div className="text-center mb-16">
              <p className="text-secondary font-semibold mb-2 tracking-wide uppercase text-sm">
                The People Behind the Scenes
              </p>
              <h1 className="font-display text-5xl md:text-6xl text-foreground mb-4">
                {school?.name || "Gallery"}
              </h1>
              {school?.district && (
                <p className="text-muted-foreground text-sm mb-3">
                  {school.district}
                </p>
              )}
              <p className="text-muted-foreground max-w-xl mx-auto">
                Meet the unsung heroes in this school community. Each portrait
                and story is shared with full consent.
              </p>
            </div>
          </AnimatedSection>

          {loading ? (
            <div className="text-center py-12">
              <p className="text-muted-foreground">Loading profiles...</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 max-w-5xl mx-auto">
              {profiles.map((profile, i) => (
                <AnimatedSection key={profile.id} delay={i * 0.1}>
                  <div className="group relative block">
                    <Link to={`/gallery/${profile.slug}`} className="block">
                      <div className="relative aspect-[3/4] bg-muted rounded-2xl overflow-hidden mb-4 shadow-lg group-hover:shadow-xl transition-shadow">
                        {profile.portrait_url ? (
                          <img
                            src={getProfileImageVariantUrl(profile.portrait_url, "card")}
                            alt={profile.name}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center text-muted-foreground bg-gradient-to-br from-muted to-card p-6 text-center">
                            <span className="font-display text-6xl opacity-30 mb-3">
                              {profile.name[0]}
                            </span>
                            <p className="text-xs uppercase tracking-widest text-secondary font-semibold">
                              Portrait in progress
                            </p>
                            <p className="text-[11px] text-muted-foreground italic mt-1">
                              A hand-drawn portrait is being prepared
                            </p>
                          </div>
                        )}
                        {profile.portrait_kind === "interim_illustration" && (
                          <span className="absolute bottom-3 left-3 rounded-full bg-background/85 px-2.5 py-1 text-[10px] uppercase tracking-wider text-muted-foreground">
                            {INTERIM_ILLUSTRATION_LABEL}
                          </span>
                        )}
                      </div>
                      <h2 className="font-display text-xl text-foreground group-hover:text-secondary transition-colors">
                        {profile.name}
                      </h2>
                      <p className="text-muted-foreground text-sm">
                        {profile.role}
                        {profile.department && `, ${profile.department}`}
                      </p>
                      {profile.journalist_name && (
                        <p className="text-[11px] text-muted-foreground italic mt-1">
                          {profile.portrait_kind === "original" && profile.artist_name === profile.journalist_name
                            ? "Journalist & Artist"
                            : "Journalist"}{" "}
                          — {profile.journalist_name}
                        </p>
                      )}
                      {profile.portrait_kind && profile.portrait_kind !== "original" && (
                        <p className="text-[11px] text-muted-foreground italic mt-1">
                          {INTERIM_CAPTION}
                        </p>
                      )}
                      {profile.portrait_kind === "original" &&
                        profile.artist_name &&
                        profile.artist_name !== profile.journalist_name && (
                        <p className="text-[11px] text-muted-foreground italic mt-1">
                          Artist — {profile.artist_name}
                        </p>
                      )}
                    </Link>
                    <div className="absolute top-3 right-3 z-10">
                      <AppreciateButton
                        profileId={profile.id}
                        personName={profile.name}
                        compact
                      />
                    </div>
                  </div>
                </AnimatedSection>
              ))}
            </div>
          )}

          {!loading && profiles.length === 0 && (
            <AnimatedSection delay={0.3}>
              <div className="text-center mt-4 p-12 bg-card rounded-2xl border border-border max-w-lg mx-auto">
                <p className="text-muted-foreground mb-4">
                  No published profiles yet. Check back soon!
                </p>
                <Link
                  to="/nominate"
                  className="inline-flex items-center gap-2 text-secondary font-medium hover:underline"
                >
                  Nominate someone <ArrowRight size={16} />
                </Link>
              </div>
            </AnimatedSection>
          )}

          {!loading && profiles.length > 0 && (
            <AnimatedSection delay={profiles.length * 0.1 + 0.2}>
              <div className="text-center mt-16">
                <Link
                  to="/nominate"
                  className="inline-flex items-center gap-2 text-secondary font-medium hover:underline"
                >
                  Know someone who deserves to be seen? Nominate them{" "}
                  <ArrowRight size={16} />
                </Link>
              </div>
            </AnimatedSection>
          )}
        </div>
      </section>
    </Layout>
  );
};

export default Gallery;
