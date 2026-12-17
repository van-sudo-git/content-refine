import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { Upload, X, Save, Eye, Trash2, Plus, ArrowLeft, Image as ImageIcon, QrCode, ExternalLink } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/hooks/use-toast";
import { generateAndUploadProfileQR } from "@/lib/profileQr";
import ProfileCreditEditor from "@/components/ProfileCreditEditor";
import { ProfileCredit, saveProfileCredits } from "@/lib/profileCredits";
import InterimPortraitEditor from "@/components/InterimPortraitEditor";
import { INTERIM_IMAGE_TYPES } from "@/lib/displayPortrait";

interface ProfileImage {
  id: string;
  image_url: string;
  image_type: string;
  sort_order: number;
}

interface Profile {
  id: string;
  slug: string;
  name: string;
  role: string;
  department: string | null;
  bio: string | null;
  school_id: string | null;
  nomination_id: string | null;
  reflection_quote: string | null;
  reflection_video_url: string | null;
  reflection_recorded_date: string | null;
  status: string;
  consent_status: string;
  consent_requested_at: string | null;
  consent_approved_at: string | null;
  consent_method: string | null;
  created_at: string;
}

interface AdminProfileManagerProps {
  schoolId: string | null;
}

interface ProfileForm {
  name: string;
  slug: string;
  role: string;
  department: string;
  featuredQuote: string;
  story: string;
  reflectionQuote: string;
  reflectionVideoUrl: string;
  reflectionRecordedDate: string;
}

// Profiles already store the featured quote inside bio as a quoted paragraph.
// Keep that formatting detail out of the admin form too.
const splitBio = (bio: string | null) => {
  if (!bio) return { featuredQuote: "", story: "" };

  const lines = bio.split("\n");
  const quoteIndex = lines.findIndex((line) => {
    const trimmed = line.trim();
    return /^["“].+["”]$/.test(trimmed);
  });

  if (quoteIndex === -1) {
    return { featuredQuote: "", story: bio };
  }

  const featuredQuote = lines[quoteIndex]
    .trim()
    .replace(/^["“]|["”]$/g, "");

  const story = lines
    .filter((_, index) => index !== quoteIndex)
    .join("\n")
    .trim();

  return { featuredQuote, story };
};

const buildBio = (story: string, featuredQuote: string) => {
  const storyLines = story
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const quote = featuredQuote.trim();

  if (!quote) return storyLines.join("\n") || null;
  if (storyLines.length === 0) return `"${quote}"`;

  // The public profile already styles a quoted paragraph as the pull quote.
  return [
    storyLines[0],
    `"${quote}"`,
    ...storyLines.slice(1),
  ].join("\n");
};

const AdminProfileManager = ({ schoolId }: AdminProfileManagerProps) => {
  const navigate = useNavigate();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [images, setImages] = useState<ProfileImage[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [credits, setCredits] = useState<ProfileCredit[] | null>(null);
  const [originalCredits, setOriginalCredits] = useState<ProfileCredit[]>([]);
  const loadCredits = useCallback((loaded: ProfileCredit[]) => {
    setOriginalCredits(loaded);
    setCredits(loaded);
  }, []);
  const [consentEmail, setConsentEmail] = useState("");
  const [personalMessage, setPersonalMessage] = useState("");
  const [requestingConsent, setRequestingConsent] = useState(false);
  const [recordingConsent, setRecordingConsent] = useState(false);
  const [isJournalist, setIsJournalist] = useState(false);
  const [form, setForm] = useState<ProfileForm>({
    name: "",
    slug: "",
    role: "",
    department: "",
    featuredQuote: "",
    story: "",
    reflectionQuote: "",
    reflectionVideoUrl: "",
    reflectionRecordedDate: "",
  });

  useEffect(() => {
    if (!schoolId) return;

    supabase
      .from("profiles")
      .select("*")
      .eq("school_id", schoolId)  // ADD THE School id
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (data) setProfiles(data as Profile[]);
      });
  }, [schoolId]);

  useEffect(() => {
    if (!schoolId) {
      setIsJournalist(false);
      return;
    }

    const loadJournalistRole = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const email = user?.email?.toLowerCase();

      if (!email) {
        setIsJournalist(false);
        return;
      }

      const { data } = await supabase
        .from("club_roles")
        .select("id")
        .eq("school_id", schoolId)
        .eq("role", "journalist")
        .eq("email", email)
        .limit(1)
        .maybeSingle();

      setIsJournalist(Boolean(data));
    };

    loadJournalistRole();
  }, [schoolId]);

  const loadProfiles = async () => {
    const { data } = await supabase
      .from("profiles")
      .select("*")
      .eq("school_id", schoolId)
      .order("created_at", { ascending: false });
    if (data) setProfiles(data as Profile[]);
  };

  const loadImages = async (profileId: string) => {
    const { data } = await supabase
      .from("profile_images")
      .select("*")
      .eq("profile_id", profileId)
      .order("sort_order");
    if (data) setImages(data as ProfileImage[]);
  };

  const startNew = () => {
    setCredits(null);
    setOriginalCredits([]);
    setIsNew(true);
    setEditing(null);
    setImages([]);
    setConsentEmail("");
    setPersonalMessage("");
    setForm({
      name: "",
      slug: "",
      role: "",
      department: "",
      featuredQuote: "",
      story: "",
      reflectionQuote: "",
      reflectionVideoUrl: "",
      reflectionRecordedDate: "",
    });
  };

  const startEdit = async (profile: Profile) => {
    setCredits(null);
    setOriginalCredits([]);
    setIsNew(false);
    setEditing(profile);
    setConsentEmail("");
    setPersonalMessage("");

    const { featuredQuote, story } = splitBio(profile.bio);

    setForm({
      name: profile.name,
      slug: profile.slug,
      role: profile.role,
      department: profile.department || "",
      featuredQuote,
      story,
      reflectionQuote: profile.reflection_quote ?? "",
      reflectionVideoUrl: profile.reflection_video_url ?? "",
      reflectionRecordedDate: profile.reflection_recorded_date ?? "",
    });
    await loadImages(profile.id);
  };

  const generateSlug = (name: string) =>
    name
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .trim();

  const handleNameChange = (value: string) => {
    setForm((prev) => ({
      ...prev,
      name: value,
      slug: isNew ? generateSlug(value) : prev.slug,
    }));
  };


  const uploadImage = async (file: File, imageType: string) => {
    const profileId = editing?.id;
    if (!profileId && !isNew) return;

    setUploading(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `${form.slug || "temp"}/${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("profile-images")
        .upload(path, file);

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from("profile-images")
        .getPublicUrl(path);

      if (profileId) {
        const { data: imgData, error: insertError } = await supabase
          .from("profile_images")
          .insert({
            profile_id: profileId,
            image_url: urlData.publicUrl,
            image_type: imageType,
            sort_order: images.length,
          })
          .select()
          .single();

        if (insertError) throw insertError;
        if (imgData) setImages((prev) => [...prev, imgData as ProfileImage]);
      } else {
        setImages((prev) => [
          ...prev,
          {
            id: `temp-${Date.now()}`,
            image_url: urlData.publicUrl,
            image_type: imageType,
            sort_order: prev.length,
          },
        ]);
      }

      toast({ title: "Image uploaded" });
    } catch (error: any) {
      toast({ title: "Upload failed", description: error.message, variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const deleteImage = async (img: ProfileImage) => {
    if (img.id.startsWith("temp-")) {
      setImages((prev) => prev.filter((i) => i.id !== img.id));
      return;
    }

    const { error } = await supabase.from("profile_images").delete().eq("id", img.id);
    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
      return;
    }
    setImages((prev) => prev.filter((i) => i.id !== img.id));
    toast({ title: "Image removed" });
  };

  const saveProfile = async () => {
    if (!credits) {
      toast({ title: "Profile credits not ready", description: "Wait for credits to load, or reopen the profile if loading failed.", variant: "destructive" });
      return;
    }
    if (!form.name.trim() || !form.slug.trim() || !form.role.trim()) {
      toast({ title: "Missing fields", description: "Name, slug, and role are required.", variant: "destructive" });
      return;
    }

    setSaving(true);
    try {
      if (isNew) {
        const { data: profile, error } = await supabase
          .from("profiles")
          .insert({
            name: form.name.trim(),
            slug: form.slug.trim(),
            role: form.role.trim(),
            department: form.department.trim() || null,
            bio: buildBio(form.story, form.featuredQuote),
            reflection_quote: form.reflectionQuote.trim() || null,
            reflection_video_url: form.reflectionVideoUrl.trim() || null,
            reflection_recorded_date: form.reflectionRecordedDate || null,
            school_id: schoolId,
            status: "draft",
          })
          .select()
          .single();

        if (error) throw error;

        const newProfile = profile as Profile;
        // Keep a created draft open on a later failure; retry updates it instead of duplicating it.
        setEditing(newProfile);
        setIsNew(false);
        await saveProfileCredits(newProfile.id, [], credits);

        // Save temp images
        if (images.length > 0) {
          const imageInserts = images.map((img, idx) => ({
            profile_id: newProfile.id,
            image_url: img.image_url,
            image_type: img.image_type,
            sort_order: idx,
          }));
          await supabase.from("profile_images").insert(imageInserts);
        }

        // Auto-generate the same tracked QR used everywhere else.
        try {
          await generateAndUploadProfileQR({
            profileId: newProfile.id,
            slug: form.slug.trim(),
          });
          toast({
            title: "Profile created",
            description: "Saved as draft with QR code generated.",
          });
        } catch (qrError: any) {
          toast({
            title: "Profile created",
            description: `Draft saved, but the QR code could not be generated: ${qrError.message}`,
            variant: "destructive",
          });
        }
      } else if (editing) {
        const { error } = await supabase
          .from("profiles")
          .update({
            name: form.name.trim(),
            slug: form.slug.trim(),
            role: form.role.trim(),
            department: form.department.trim() || null,
            bio: buildBio(form.story, form.featuredQuote),
            reflection_quote: form.reflectionQuote.trim() || null,
            reflection_video_url: form.reflectionVideoUrl.trim() || null,
            reflection_recorded_date: form.reflectionRecordedDate || null,
          })
          .eq("id", editing.id);

        if (error) throw error;

        // Update redirect destination if slug changed
        await saveProfileCredits(editing.id, originalCredits, credits);
        if (editing.slug !== form.slug.trim()) {
          const destinationUrl = `https://nowweseeyou.org/gallery/${form.slug.trim()}`;

          await supabase
            .from("redirects")
            .update({
              destination_url: destinationUrl,
              profile_slug: form.slug.trim(),
            })
            .eq("profile_slug", editing.slug);
        }

        toast({ title: "Profile updated" });
      }

      setEditing(null);
      setIsNew(false);
      setImages([]);
      setConsentEmail("");
      setPersonalMessage("");
      loadProfiles();
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message?.includes("duplicate")
          ? "A profile with this slug already exists."
          : error.message,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  /** Manually generate/regenerate a QR code for an existing profile */
  const handleGenerateQR = async (profileId: string, slug: string) => {
    setUploading(true);

    try {
      await generateAndUploadProfileQR({ profileId, slug });
      toast({
        title: "QR Code generated!",
        description:
          "QR code has been added to the profile and scans use the tracked analytics redirect.",
      });
      await loadImages(profileId);
    } catch (error: any) {
      toast({
        title: "QR generation failed",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setUploading(false);
    }
  };

  const requestPublicationPermission = async (reusePreviousEmail = false) => {
    if (!editing) return;

    const email = consentEmail.trim();

    if (!reusePreviousEmail && !email) {
      toast({
        title: "Email required",
        description: "Enter the staff member's email address.",
        variant: "destructive",
      });
      return;
    }

    setRequestingConsent(true);

    try {
      const { data, error } = await supabase.functions.invoke(
        "request-profile-consent",
        {
          body: {
            profileId: editing.id,
            mode: "email",
            email: reusePreviousEmail ? undefined : email,
            reusePreviousEmail,
            personalMessage: personalMessage.trim() || undefined,
          },
        },
      );

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      setEditing((current) =>
        current
          ? {
              ...current,
              consent_status: "requested",
              consent_requested_at: data?.requestedAt ?? new Date().toISOString(),
              consent_approved_at: null,
              consent_method: null,
            }
          : current,
      );

      if (!reusePreviousEmail) setConsentEmail("");
      setPersonalMessage("");

      toast({
        title: reusePreviousEmail
          ? "Updated profile sent for review"
          : "Permission requested",
        description: data?.recipientEmail
          ? `A private review link was sent to ${data.recipientEmail}.`
          : "A private review link was sent.",
      });

      await loadProfiles();
    } catch (error: any) {
      toast({
        title: reusePreviousEmail
          ? "Could not resend updated profile"
          : "Could not request permission",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setRequestingConsent(false);
    }
  };

  const recordInPersonPermission = async () => {
    if (!editing) return;

    const confirmed = confirm(
      `I confirm that ${editing.name} reviewed the profile and explicitly gave permission for the profile and its media to be published publicly.`,
    );

    if (!confirmed) return;

    setRecordingConsent(true);

    try {
      const { data, error } = await supabase.functions.invoke(
        "request-profile-consent",
        {
          body: {
            profileId: editing.id,
            mode: "in_person",
          },
        },
      );

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      setEditing((current) =>
        current
          ? {
              ...current,
              consent_status: "approved",
              consent_approved_at: data?.approvedAt ?? new Date().toISOString(),
              consent_method: "in_person",
            }
          : current,
      );

      toast({
        title: "Permission recorded",
        description: "In-person publication permission has been recorded. The profile is still a draft until you publish it.",
      });

      await loadProfiles();
    } catch (error: any) {
      toast({
        title: "Could not record permission",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setRecordingConsent(false);
    }
  };

  const toggleStatus = async (profile: Profile) => {
    if (profile.status !== "published" && profile.consent_status !== "approved") {
      toast({
        title: "Permission required",
        description: "This profile cannot be published until the person being recognized has approved publication.",
        variant: "destructive",
      });
      return;
    }

    const newStatus = profile.status === "published" ? "draft" : "published";
    const { error } = await supabase
      .from("profiles")
      .update({ status: newStatus })
      .eq("id", profile.id);

    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
      return;
    }

    // Publishing is already synchronized by the database trigger.
    // When an admin unpublishes for revisions, put the linked nomination back into active work too.
    if (newStatus === "draft" && profile.nomination_id) {
      const { error: nominationError } = await supabase
        .from("nominations")
        .update({ status: "in_progress" })
        .eq("id", profile.nomination_id)
        .eq("status", "published");

      if (nominationError) {
        toast({
          title: "Profile unpublished",
          description: "The profile is now a draft, but the nomination status could not be updated.",
          variant: "destructive",
        });
        await loadProfiles();
        return;
      }
    }

    toast({
      title: newStatus === "published" ? "Profile published!" : "Profile unpublished for revisions",
    });
    loadProfiles();
  };

  const deleteProfile = async (id: string) => {
    if (!confirm("Delete this profile and all its images? This cannot be undone.")) return;

    const { error } = await supabase.from("profiles").delete().eq("id", id);
    if (error) {
      toast({ title: "Error", description: error.message, variant: "destructive" });
      return;
    }

    toast({ title: "Profile deleted" });
    loadProfiles();
  };

  const openProfilePreview = (profile: Profile) => {
    const path =
      profile.status === "published"
        ? `/gallery/${encodeURIComponent(profile.slug)}`
        : `/admin/profiles/${encodeURIComponent(profile.id)}/preview`;

    window.open(path, "_blank", "noopener,noreferrer");
  };

  // Editor view
  if (isNew || editing) {
    const hasQR = images.some((img) => img.image_type === "qr");
    // Interim portraits are managed in their own section above the image grid.
    const galleryImages = images.filter((img) => !INTERIM_IMAGE_TYPES.includes(img.image_type));

    return (
      <div className="space-y-6">
        <button
          onClick={() => { setEditing(null); setIsNew(false); setImages([]); setConsentEmail(""); setPersonalMessage(""); }}
          className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors text-sm"
        >
          <ArrowLeft size={14} /> Back to profiles
        </button>

        <h3 className="font-display text-2xl text-foreground">
          {isNew ? "New Profile" : `Editing: ${editing?.name}`}
        </h3>

        <div className="bg-card rounded-xl border border-border p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Name *</Label>
              <Input
                value={form.name}
                onChange={(e) => handleNameChange(e.target.value)}
                placeholder="e.g. Brad Fisher"
              />
            </div>
            <div className="space-y-2">
              <Label>URL Slug *</Label>
              <Input
                value={form.slug}
                onChange={(e) => setForm((p) => ({ ...p, slug: e.target.value }))}
                placeholder="e.g. brad-fisher"
              />
              <p className="text-xs text-muted-foreground">/gallery/{form.slug || "..."}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Role *</Label>
              <Input
                value={form.role}
                onChange={(e) => setForm((p) => ({ ...p, role: e.target.value }))}
                placeholder="e.g. Head Custodian"
              />
            </div>
            <div className="space-y-2">
              <Label>Department</Label>
              <Input
                value={form.department}
                onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
                placeholder="e.g. Facilities"
              />
            </div>
          </div>

          <ProfileCreditEditor
            key={editing?.id || "new"}
            schoolId={schoolId}
            profileId={editing?.id}
            value={credits}
            onLoad={loadCredits}
            onChange={setCredits}
          />

          <div className="space-y-2">
            <Label>Featured Quote (optional)</Label>
            <p className="text-xs text-muted-foreground">
              A short quote from the staff member that captures their voice. It will be placed
              automatically after the opening paragraph.
            </p>
            <Input
              value={form.featuredQuote}
              onChange={(e) => setForm((p) => ({ ...p, featuredQuote: e.target.value }))}
              placeholder="A warm welcome can make a difference in someone's day."
            />
          </div>

          <div className="space-y-2">
            <Label>Bio / Story</Label>
            <Textarea
              value={form.story}
              onChange={(e) => setForm((p) => ({ ...p, story: e.target.value }))}
              placeholder="Tell their story... Use multiple paragraphs separated by line breaks."
              className="min-h-[200px]"
            />
          </div>

          <div className="border-t border-border pt-5 space-y-4">
            <div>
              <p className="text-sm font-semibold text-foreground">Staff Reflection (optional)</p>
              <p className="text-xs text-muted-foreground mt-1">
                A reflection shared by the staff member after seeing or participating in the project.
              </p>
            </div>

            <div className="space-y-2">
              <Label>Reflection Quote</Label>
              <Textarea
                value={form.reflectionQuote}
                onChange={(e) => setForm((p) => ({ ...p, reflectionQuote: e.target.value }))}
                placeholder="What did this recognition or portrait mean to them?"
                className="min-h-[100px]"
              />
            </div>

            <div className="space-y-2">
              <Label>Reflection Video URL</Label>
              <Input
                type="url"
                value={form.reflectionVideoUrl}
                onChange={(e) => setForm((p) => ({ ...p, reflectionVideoUrl: e.target.value }))}
                placeholder="https://..."
              />
              <p className="text-xs text-muted-foreground">Optional. Use a public YouTube, Vimeo, or direct video URL.</p>
            </div>

            <div className="space-y-2">
              <Label>Recorded Date</Label>
              <Input
                type="date"
                value={form.reflectionRecordedDate}
                onChange={(e) => setForm((p) => ({ ...p, reflectionRecordedDate: e.target.value }))}
              />
            </div>
          </div>
        </div>

        {/* Publication Permission */}
        {editing && editing.status !== "published" && (
          <div className="bg-card rounded-xl border border-border p-6 space-y-5">
            <div>
              <h4 className="font-display text-lg text-foreground">Publication Permission</h4>
              <p className="text-xs text-muted-foreground mt-1">
                The person being recognized must approve the profile before it can be published.
              </p>
            </div>

            {editing.consent_status === "approved" ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-sm font-semibold text-emerald-800">Permission received</p>
                <p className="text-xs text-emerald-700 mt-1">
                  {editing.consent_method === "in_person"
                    ? "Explicit permission was recorded in person."
                    : editing.consent_method === "legacy"
                      ? "This profile was published before the permission workflow was introduced."
                      : "The staff member approved publication using their private review link."}
                </p>

                {editing.consent_approved_at && (
                  <p className="text-xs text-emerald-700 mt-2">
                    Approved{" "}
                    {new Date(editing.consent_approved_at).toLocaleDateString("en-US", {
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </p>
                )}
              </div>
            ) : (
              <>
                {editing.consent_status === "requested" && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <p className="text-sm font-semibold text-amber-800">Awaiting permission</p>
                    <p className="text-xs text-amber-700 mt-1">
                      A private review link has been sent. You can send a new link below if needed.
                    </p>

                    {editing.consent_requested_at && (
                      <p className="text-xs text-amber-700 mt-2">
                        Requested{" "}
                        {new Date(editing.consent_requested_at).toLocaleDateString("en-US", {
                          month: "long",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </p>
                    )}
                  </div>
                )}

                {editing.consent_status === "requested" && (
                  <div className="space-y-2">
                    <Button
                      type="button"
                      onClick={() => requestPublicationPermission(true)}
                      disabled={requestingConsent || recordingConsent}
                      className="bg-secondary text-secondary-foreground hover:bg-secondary/90"
                    >
                      {requestingConsent
                        ? "Sending..."
                        : "Resend Updated Profile for Review"}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      Use this after making requested changes. The previous review link will stop working and a fresh 7-day review link will be sent to the same staff email.
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <Label>
                    {editing.consent_status === "requested"
                      ? "Send to a Different Staff Email"
                      : "Staff Member Email"}
                  </Label>
                  <Input
                    type="email"
                    value={consentEmail}
                    onChange={(e) => setConsentEmail(e.target.value)}
                    placeholder="name@example.com"
                  />
                  <p className="text-xs text-muted-foreground">
                    The requesting administrator is the Reply-To contact. Assigned Journalist, Artist, and Photographer emails are copied when available so the staff member can use Reply All.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label>Personal Message (optional)</Label>
                  <Textarea
                    value={personalMessage}
                    onChange={(e) => setPersonalMessage(e.target.value)}
                    placeholder={`Hi ${form.name.split(" ")[0] || "there"}, thank you for taking the time to review this. Please let us know if you would like anything changed before approving it.`}
                    className="min-h-[100px]"
                    maxLength={1200}
                  />
                  <p className="text-xs text-muted-foreground">
                    This note appears near the top of the permission email. It is not saved to the public profile.
                  </p>
                </div>

                <div className="flex flex-wrap gap-3">
                  {editing.consent_status !== "requested" && (
                    <Button
                      type="button"
                      onClick={() => requestPublicationPermission(false)}
                      disabled={requestingConsent || recordingConsent || !consentEmail.trim()}
                      className="bg-secondary text-secondary-foreground hover:bg-secondary/90"
                    >
                      {requestingConsent ? "Sending..." : "Request Permission"}
                    </Button>
                  )}

                  {editing.consent_status === "requested" && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => requestPublicationPermission(false)}
                      disabled={requestingConsent || recordingConsent || !consentEmail.trim()}
                    >
                      Send Review Link to This Email
                    </Button>
                  )}

                  <Button
                    type="button"
                    variant="outline"
                    onClick={recordInPersonPermission}
                    disabled={requestingConsent || recordingConsent}
                  >
                    {recordingConsent ? "Recording..." : "Record In-Person Permission"}
                  </Button>
                </div>

                <p className="text-xs text-muted-foreground">
                  Use in-person permission only after the person has reviewed the profile and explicitly agreed that the profile and its media may be published publicly.
                </p>
              </>
            )}
          </div>
        )}

        {/* Interim portrait: managed separately so original artwork is never touched */}
        {editing ? (
          <InterimPortraitEditor
            key={editing.id}
            profileId={editing.id}
            personName={form.name || editing.name}
            hasOriginalPortrait={images.some((img) => img.image_type === "portrait")}
            existingImages={images
              .filter((img) => img.image_type === "additional")
              .map((img) => ({ id: img.id, url: img.image_url }))}
          />
        ) : (
          <div className="bg-card rounded-xl border border-border p-6">
            <h4 className="font-display text-lg text-foreground">Interim portrait</h4>
            <p className="text-sm text-muted-foreground mt-1">
              Save the profile first. You can then add a photograph or generate an illustration to show until the student artwork is ready.
            </p>
          </div>
        )}

        {/* Image Management */}
        <div className="bg-card rounded-xl border border-border p-6 space-y-5">
          <h4 className="font-display text-lg text-foreground">Images</h4>

          {/* Upload buttons */}
          <div className="flex flex-wrap gap-3">
            {[
              { type: "portrait", label: "Portrait" },
              { type: "additional", label: "Additional Photo" },
            ].map(({ type, label }) => (
              <label key={type} className="cursor-pointer">
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) uploadImage(file, type);
                    e.target.value = "";
                  }}
                  disabled={uploading}
                />
                <span className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-background text-sm text-foreground hover:bg-muted transition-colors">
                  <Upload size={14} /> {uploading ? "Uploading..." : `Upload ${label}`}
                </span>
              </label>
            ))}

            {/* Generate QR button (only for existing profiles) */}
            {editing && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => handleGenerateQR(editing.id, form.slug)}
                disabled={uploading || !form.slug.trim()}
                className="inline-flex items-center gap-2 px-4 py-2"
              >
                <QrCode size={14} /> {hasQR ? "Regenerate QR Code" : "Generate QR Code"}
              </Button>
            )}
          </div>

          {isNew && form.slug && (
            <p className="text-xs text-muted-foreground italic">
              A QR code will be auto-generated when you save the profile.
            </p>
          )}

          {/* Image grid */}
          {galleryImages.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {galleryImages.map((img) => (
                <div key={img.id} className="relative group">
                  <div className="aspect-square rounded-lg overflow-hidden border border-border bg-muted">
                    <img src={img.image_url} alt="" className="w-full h-full object-cover" />
                  </div>
                  <Badge className="absolute top-2 left-2 text-[10px]">{img.image_type}</Badge>
                  <button
                    onClick={() => deleteImage(img)}
                    className="absolute top-2 right-2 bg-background/80 rounded-full p-1 text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    <X size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}

          {galleryImages.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">
              <ImageIcon size={32} className="mx-auto mb-2 opacity-30" />
              <p className="text-sm">No images yet. Upload a portrait to get started.</p>
            </div>
          )}
        </div>

        <div className="flex gap-3">
          <Button onClick={saveProfile} disabled={saving} className="bg-secondary text-secondary-foreground hover:bg-secondary/90">
            <Save size={14} /> {saving ? "Saving..." : "Save Profile"}
          </Button>
          <Button variant="outline" onClick={() => { setEditing(null); setIsNew(false); setImages([]); setConsentEmail(""); setPersonalMessage(""); }}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  // List view
  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <p className="text-muted-foreground text-sm">
            Manage gallery profiles. QR codes are auto-generated on save.
          </p>
          {isJournalist && (
            <p className="text-muted-foreground text-xs mt-1">
              For nominated staff, start or edit the profile from your Journalist assignments so it stays linked to the nomination.
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isJournalist && (
            <Button variant="outline" onClick={() => navigate("/club")}>
              My Journalist Assignments
            </Button>
          )}
          <Button onClick={startNew} className="bg-secondary text-secondary-foreground hover:bg-secondary/90">
            <Plus size={14} /> Create Standalone Profile
          </Button>
        </div>
      </div>

      {profiles.length === 0 ? (
        <div className="bg-card rounded-xl border border-border p-12 text-center">
          <p className="text-muted-foreground">No profiles yet. Create your first one!</p>
        </div>
      ) : (
        profiles.map((profile) => (
          <div key={profile.id} className="bg-card rounded-xl border border-border p-5 flex items-center justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-1">
                <h3 className="font-display text-lg text-foreground truncate">{profile.name}</h3>
                <Badge className={profile.status === "published" ? "bg-emerald-100 text-emerald-800 border-0" : "bg-amber-100 text-amber-800 border-0"}>
                  {profile.status}
                </Badge>
                {profile.status !== "published" && profile.consent_status === "approved" && (
                  <Badge className="bg-emerald-100 text-emerald-800 border-0">
                    Permission received
                  </Badge>
                )}
                {profile.status !== "published" && profile.consent_status === "requested" && (
                  <Badge className="bg-amber-100 text-amber-800 border-0">
                    Awaiting permission
                  </Badge>
                )}
                {profile.status !== "published" && (!profile.consent_status || profile.consent_status === "not_requested") && (
                  <Badge variant="outline">
                    Permission needed
                  </Badge>
                )}
              </div>
              <p className="text-muted-foreground text-sm truncate">{profile.role} · /gallery/{profile.slug}</p>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <Button
                size="sm"
                variant="outline"
                onClick={() => openProfilePreview(profile)}
              >
                <ExternalLink size={14} /> Preview
              </Button>
              <Button size="sm" variant="outline" onClick={() => startEdit(profile)}>
                Edit
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => toggleStatus(profile)}
                disabled={profile.status !== "published" && profile.consent_status !== "approved"}
                title={profile.status !== "published" && profile.consent_status !== "approved" ? "Publication permission is required first" : undefined}
                className={profile.status === "published" ? "text-amber-600" : "text-emerald-600"}
              >
                <Eye size={14} /> {profile.status === "published" ? "Unpublish" : "Publish"}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => deleteProfile(profile.id)}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 size={14} />
              </Button>
            </div>
          </div>
        ))
      )}
    </div>
  );
};

export default AdminProfileManager;
