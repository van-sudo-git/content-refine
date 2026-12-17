import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { toast } from "@/hooks/use-toast";
import {
  INTERIM_CAPTION,
  INTERIM_ILLUSTRATION_LABEL,
  InterimPortraitMode,
} from "@/lib/displayPortrait";

const PRIVATE_BUCKET = "interim-portrait-private";
const SUPPORTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

interface InterimStatus {
  mode: InterimPortraitMode;
  hasOriginalPortrait: boolean;
  interimImage: { url: string; type: string } | null;
  preview: { generationId: string; referencePath: string; previewUrl: string | null } | null;
}

interface InterimPortraitEditorProps {
  profileId: string;
  personName: string;
  hasOriginalPortrait: boolean;
  /** Images already uploaded to this profile that can be picked instead of uploading again. */
  existingImages?: { id: string; url: string }[];
}

// Calls the backend function, which checks own-school admin access and consent.
const callInterim = async <T,>(body: Record<string, unknown>): Promise<T> => {
  const { data, error } = await supabase.functions.invoke("interim-portrait", { body });
  if (error) {
    let message = error.message;
    try {
      const details = await (error as { context?: Response }).context?.json();
      if (details?.error) message = details.error;
    } catch {
      // Keep the generic message when the response has no readable body.
    }
    throw new Error(message);
  }
  return data as T;
};

// Shrinks large phone photos before upload so they stay well under the size limit.
const downscale = async (file: File): Promise<Blob> => {
  const objectUrl = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = objectUrl;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not process the photograph.");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not process the photograph."))),
        "image/jpeg",
        0.88
      )
    );
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
};

const uploadPrivately = async (profileId: string, file: File) => {
  const blob = await downscale(file);
  const { path, token } = await callInterim<{ path: string; token: string }>({
    action: "create-upload",
    profileId,
    contentType: "image/jpeg",
  });
  const { error } = await supabase.storage
    .from(PRIVATE_BUCKET)
    .uploadToSignedUrl(path, token, blob, { contentType: "image/jpeg" });
  if (error) throw new Error(error.message);
  return path;
};

const InterimPortraitEditor = ({
  profileId,
  personName,
  hasOriginalPortrait,
  existingImages = [],
}: InterimPortraitEditorProps) => {
  const queryClient = useQueryClient();
  const queryKey = ["admin", "interim-portrait", profileId];
  const firstName = personName.trim().split(/\s+/)[0] || "The featured person";

  const { data: status, isPending, isError, error } = useQuery({
    queryKey,
    queryFn: () => callInterim<InterimStatus>({ action: "status", profileId }),
    refetchOnWindowFocus: false,
  });

  const [choice, setChoice] = useState<InterimPortraitMode>("placeholder");
  const [style, setStyle] = useState<"watercolor" | "charcoal">("watercolor");
  const [file, setFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [pickedImageId, setPickedImageId] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  const [preview, setPreview] = useState<InterimStatus["preview"]>(null);
  const loadedFor = useRef<string | null>(null);

  // Start on whatever is saved for this profile, once per profile.
  useEffect(() => {
    if (!status || loadedFor.current === profileId) return;
    loadedFor.current = profileId;
    setChoice(status.preview ? "illustration" : status.mode);
    setPreview(status.preview);
  }, [status, profileId]);

  useEffect(() => {
    if (!file) {
      setLocalPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setLocalPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pickedImage = file ? null : existingImages.find((image) => image.id === pickedImageId) ?? null;
  const hasNewSource = Boolean(file || pickedImage);
  const sourcePreview = localPreview ?? pickedImage?.url ?? null;

  // A new upload, or a private copy of the picked profile image.
  const prepareReference = async () => {
    if (file) return uploadPrivately(profileId, file);
    if (!pickedImage) return null;
    const { path } = await callInterim<{ path: string }>({
      action: "use-existing-image",
      profileId,
      imageId: pickedImage.id,
    });
    return path;
  };

  const resetInputs = () => {
    setFile(null);
    setPickedImageId(null);
    setConsent(false);
  };

  const pickFile = (picked: File | undefined) => {
    if (!picked) return;
    if (!SUPPORTED_TYPES.includes(picked.type.toLowerCase())) {
      toast({
        title: "Unsupported photograph",
        description: "Please choose a JPG, PNG or WebP image. HEIC photos should be converted first.",
        variant: "destructive",
      });
      return;
    }
    setFile(picked);
    setPickedImageId(null);
    setConsent(false);
  };

  const pickExisting = (imageId: string) => {
    setFile(null);
    setPickedImageId(imageId);
    setConsent(false);
  };

  const onFailure = (title: string) => (failure: Error) =>
    toast({ title, description: failure.message, variant: "destructive" });
  const refresh = () => queryClient.invalidateQueries({ queryKey });

  const generate = useMutation({
    mutationFn: async () => {
      const referencePath = (await prepareReference()) ?? preview?.referencePath;
      if (!referencePath) throw new Error("Choose a reference photograph first.");
      return callInterim<NonNullable<InterimStatus["preview"]>>({
        action: "generate",
        style,
        profileId,
        referencePath,
        consentConfirmed: true,
      });
    },
    onSuccess: (result) => {
      setPreview(result);
      setFile(null);
      setPickedImageId(null);
      toast({ title: "Illustration ready", description: "Review the preview, then save it or regenerate." });
    },
    onError: onFailure("Could not generate the illustration"),
  });

  const saveIllustration = useMutation({
    mutationFn: () =>
      callInterim({ action: "save-illustration", profileId, generationId: preview?.generationId, consentConfirmed: true }),
    onSuccess: () => {
      setPreview(null);
      resetInputs();
      refresh();
      toast({ title: "Interim illustration saved" });
    },
    onError: onFailure("Could not save the illustration"),
  });

  const discardPreview = useMutation({
    mutationFn: () => callInterim({ action: "discard-preview", profileId, generationId: preview?.generationId }),
    onSuccess: () => {
      setPreview(null);
      resetInputs();
      refresh();
    },
    onError: onFailure("Could not discard the preview"),
  });

  const savePhoto = useMutation({
    mutationFn: async () => {
      const referencePath = await prepareReference();
      if (!referencePath) throw new Error("Choose a photograph first.");
      return callInterim({
        action: "save-photo",
        profileId,
        referencePath,
        consentConfirmed: true,
        publicDisplayApproved: true,
      });
    },
    onSuccess: () => {
      resetInputs();
      refresh();
      toast({ title: "Interim photograph saved" });
    },
    onError: onFailure("Could not save the photograph"),
  });

  const remove = useMutation({
    mutationFn: () => callInterim({ action: "remove", profileId }),
    onSuccess: () => {
      setPreview(null);
      resetInputs();
      setChoice("placeholder");
      refresh();
      toast({ title: "Interim portrait removed", description: "The default placeholder is shown again." });
    },
    onError: onFailure("Could not remove the interim portrait"),
  });

  const busy =
    generate.isPending || saveIllustration.isPending || discardPreview.isPending || savePhoto.isPending || remove.isPending;

  const changeChoice = (value: string) => {
    setChoice(value as InterimPortraitMode);
    resetInputs();
  };

  const filePicker = (label: string) => (
    <label className={busy ? "pointer-events-none opacity-60" : "cursor-pointer"}>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        disabled={busy}
        onChange={(event) => {
          pickFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <span className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-border bg-background text-sm text-foreground hover:bg-muted transition-colors">
        <Upload size={14} /> {label}
      </span>
    </label>
  );

  const existingPicker = existingImages.length > 0 && (
    <div className="space-y-2">
      <p className="text-xs text-muted-foreground">Or choose one of this profile’s uploaded images:</p>
      <div className="flex flex-wrap gap-2">
        {existingImages.map((image, index) => (
          <button
            key={image.id}
            type="button"
            disabled={busy}
            aria-label={`Use uploaded image ${index + 1}`}
            aria-pressed={pickedImage?.id === image.id}
            onClick={() => pickExisting(image.id)}
            className={`h-16 w-16 overflow-hidden rounded-md border-2 transition-colors disabled:opacity-60 ${
              pickedImage?.id === image.id ? "border-secondary" : "border-border hover:border-muted-foreground"
            }`}
          >
            <img src={image.url} alt="" loading="lazy" className="h-full w-full object-cover" />
          </button>
        ))}
      </div>
    </div>
  );

  const consentBox = (id: string, text: string) => (
    <div className="flex items-start gap-3">
      <Checkbox
        id={id}
        checked={consent}
        disabled={busy}
        onCheckedChange={(checked) => setConsent(checked === true)}
        className="mt-0.5"
      />
      <Label htmlFor={id} className="text-sm font-normal leading-relaxed text-foreground">
        {text}
      </Label>
    </div>
  );

  const frame = (src: string, alt: string, label?: string) => (
    <div className="w-40">
      <div className="relative aspect-[4/5] rounded-lg overflow-hidden border border-border bg-muted">
        <img src={src} alt={alt} className="w-full h-full object-cover" />
        {label && (
          <span className="absolute bottom-1.5 left-1.5 right-1.5 rounded bg-background/85 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-muted-foreground text-center">
            {label}
          </span>
        )}
      </div>
    </div>
  );

  return (
    <div className="bg-card rounded-xl border border-border p-6 space-y-5">
      <div>
        <h4 className="font-display text-lg text-foreground">Interim portrait</h4>
        <p className="text-sm text-muted-foreground mt-1">
          Optional. Shown on the gallery and profile page until the original student artwork is uploaded, with the
          note “{INTERIM_CAPTION}”
        </p>
      </div>

      {isPending && (
        <p className="text-sm text-muted-foreground inline-flex items-center gap-2">
          <Loader2 size={14} className="animate-spin" /> Loading interim portrait…
        </p>
      )}
      {isError && (
        <p className="text-sm text-destructive" role="alert">
          {(error as Error).message}
        </p>
      )}

      {status && (
        <>
          {(hasOriginalPortrait || status.hasOriginalPortrait) && (
            <p className="text-sm rounded-lg bg-muted px-4 py-3 text-muted-foreground">
              The original portrait is uploaded, so it is shown instead of any interim portrait.
            </p>
          )}

          {status.interimImage && (
            <div className="flex flex-wrap items-end gap-4">
              {frame(
                status.interimImage.url,
                `Current interim portrait of ${personName}`,
                status.interimImage.type === "interim_illustration" ? INTERIM_ILLUSTRATION_LABEL : undefined
              )}
              <div className="space-y-2">
                <p className="text-sm text-foreground">
                  Current interim portrait:{" "}
                  {status.interimImage.type === "interim_illustration" ? "illustration" : "photograph"}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Remove the interim portrait and go back to the default placeholder?")) remove.mutate();
                  }}
                  className="text-destructive"
                >
                  <Trash2 size={14} /> {remove.isPending ? "Removing…" : "Remove interim portrait"}
                </Button>
              </div>
            </div>
          )}

          <RadioGroup value={choice} onValueChange={changeChoice} disabled={busy} className="gap-3">
            {[
              { value: "placeholder", label: "Default placeholder", hint: "“Portrait in progress” with the person’s initial." },
              { value: "photo", label: "Upload a real photograph", hint: "Shown publicly as the interim portrait." },
              {
                value: "illustration",
                label: "Generate an illustration",
                hint: "Watercolor or charcoal sketch with softly suggested features, made from a reference photograph.",
              },
            ].map((option) => (
              <div key={option.value} className="flex items-start gap-3">
                <RadioGroupItem value={option.value} id={`interim-${option.value}`} className="mt-1" />
                <Label htmlFor={`interim-${option.value}`} className="font-normal leading-snug">
                  <span className="text-sm text-foreground">{option.label}</span>
                  <span className="block text-xs text-muted-foreground">{option.hint}</span>
                </Label>
              </div>
            ))}
          </RadioGroup>

          {choice === "placeholder" && status.interimImage && (
            <p className="text-sm text-muted-foreground">
              Use “Remove interim portrait” above to go back to the default placeholder.
            </p>
          )}

          {choice === "photo" && (
            <div className="space-y-4 border-t border-border pt-5">
              <div className="flex flex-wrap items-end gap-4">
                {sourcePreview && frame(sourcePreview, "Selected photograph preview")}
                {filePicker(
                  hasNewSource
                    ? "Upload a different photograph"
                    : status.interimImage
                      ? "Replace with a photograph"
                      : "Upload photograph"
                )}
              </div>
              {existingPicker}
              {hasNewSource && (
                <>
                  {consentBox(
                    "interim-photo-consent",
                    `${firstName} has agreed to this photograph being shown publicly on their profile until the student artwork is ready.`
                  )}
                  <Button
                    type="button"
                    onClick={() => savePhoto.mutate()}
                    disabled={busy || !consent}
                    className="bg-secondary text-secondary-foreground hover:bg-secondary/90"
                  >
                    {savePhoto.isPending ? "Saving…" : "Save photograph as interim portrait"}
                  </Button>
                </>
              )}
            </div>
          )}

          {choice === "illustration" && (
            <div className="space-y-4 border-t border-border pt-5">
              <div className="space-y-2">
                <p id={`interim-style-label-${profileId}`} className="text-sm font-medium">Illustration style</p>
                <RadioGroup
                  aria-labelledby={`interim-style-label-${profileId}`}
                  value={style}
                  disabled={busy}
                  onValueChange={(value: "watercolor" | "charcoal") => {
                    setStyle(value);
                    setConsent(false);
                  }}
                  className="flex flex-wrap gap-5"
                >
                  {[{ value: "watercolor", label: "Watercolor" }, { value: "charcoal", label: "Charcoal sketch" }].map((option) => (
                    <div key={option.value} className="flex items-center gap-2">
                      <RadioGroupItem value={option.value} id={`interim-style-${profileId}-${option.value}`} />
                      <Label htmlFor={`interim-style-${profileId}-${option.value}`}>{option.label}</Label>
                    </div>
                  ))}
                </RadioGroup>
                <p className="text-xs text-muted-foreground">Changing style applies to your next generation, not the preview or portrait already saved.</p>
              </div>
              <div className="flex flex-wrap items-end gap-4">
                {sourcePreview && frame(sourcePreview, "Selected reference photograph")}
                {preview?.previewUrl &&
                  frame(preview.previewUrl, `Illustration preview of ${personName}`, INTERIM_ILLUSTRATION_LABEL)}
                {filePicker(hasNewSource || preview ? "Upload a different reference photograph" : "Upload reference photograph")}
              </div>
              {existingPicker}
              {preview?.previewUrl && (
                <p role="status" className="text-sm rounded-lg bg-muted px-4 py-3 text-foreground">
                  This is only a preview and is not on the profile yet. Tick the box below, then click “Save as interim
                  portrait” to keep it.
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                An uploaded reference photograph is kept private and is never shown on the website. Nothing is published until
                you save the preview. Each generation uses AI credits and can take up to a minute.
              </p>

              {(hasNewSource || preview) && (
                <>
                  {consentBox(
                    "interim-illustration-consent",
                    `${firstName} has agreed to this photograph being sent to an AI service to create an illustration, and to that illustration being shown on their profile.`
                  )}
                  <div className="flex flex-wrap gap-3">
                    <Button
                      type="button"
                      variant={preview && !hasNewSource ? "outline" : "default"}
                      onClick={() => generate.mutate()}
                      disabled={busy || !consent}
                      className={preview && !hasNewSource ? "" : "bg-secondary text-secondary-foreground hover:bg-secondary/90"}
                    >
                      {generate.isPending ? (
                        <>
                          <Loader2 size={14} className="animate-spin" /> Generating…
                        </>
                      ) : preview && !hasNewSource ? (
                        <>
                          <RefreshCw size={14} /> Regenerate
                        </>
                      ) : (
                        <>
                          <Sparkles size={14} /> Generate illustration
                        </>
                      )}
                    </Button>
                    {preview && (
                      <>
                        <Button
                          type="button"
                          onClick={() => saveIllustration.mutate()}
                          disabled={busy || !consent}
                          className="bg-secondary text-secondary-foreground hover:bg-secondary/90"
                        >
                          {saveIllustration.isPending ? "Saving…" : "Save as interim portrait"}
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => discardPreview.mutate()} disabled={busy}>
                          Discard preview
                        </Button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default InterimPortraitEditor;
