// One shared rule for which image stands in the portrait slot everywhere:
// original student artwork first, then the interim image the admin chose,
// then the placeholder (null).
export type InterimPortraitMode = "placeholder" | "photo" | "illustration";
export type DisplayPortraitKind = "original" | "interim_photo" | "interim_illustration";

export const DISPLAY_PORTRAIT_IMAGE_TYPES = [
  "portrait",
  "interim_photo",
  "interim_illustration",
];
export const INTERIM_IMAGE_TYPES = ["interim_photo", "interim_illustration"];
export const INTERIM_ILLUSTRATION_LABEL = "Interim digital illustration";
export const INTERIM_CAPTION = "Original student artwork coming soon.";

interface PortraitCandidate {
  image_url: string;
  image_type: string;
  sort_order?: number | null;
  created_at?: string | null;
}

export interface DisplayPortrait {
  url: string;
  kind: DisplayPortraitKind;
}

export const isInterimPortrait = (portrait: DisplayPortrait | null | undefined) =>
  Boolean(portrait) && portrait!.kind !== "original";

export const resolveDisplayPortrait = (
  images: PortraitCandidate[] | null | undefined,
  mode: string | null | undefined
): DisplayPortrait | null => {
  const list = images ?? [];

  // Stable sort: rows without a sort order keep the order they arrived in.
  const original = list
    .filter((image) => image.image_type === "portrait")
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))[0];
  if (original) return { url: original.image_url, kind: "original" };

  const interimType =
    mode === "photo"
      ? "interim_photo"
      : mode === "illustration"
        ? "interim_illustration"
        : null;
  if (!interimType) return null;

  const interim = list
    .filter((image) => image.image_type === interimType)
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))[0];
  return interim ? { url: interim.image_url, kind: interimType } : null;
};
