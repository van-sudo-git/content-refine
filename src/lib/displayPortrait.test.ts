import { describe, expect, it } from "vitest";
import { resolveDisplayPortrait } from "./displayPortrait";

const original = { image_url: "original.jpg", image_type: "portrait", sort_order: 0 };
const photo = { image_url: "photo.jpg", image_type: "interim_photo" };
const illustration = { image_url: "illustration.webp", image_type: "interim_illustration" };

describe("portrait shown for a profile", () => {
  it("shows the default placeholder when no interim option was chosen", () => {
    expect(resolveDisplayPortrait([], "placeholder")).toBeNull();
    expect(resolveDisplayPortrait([illustration, photo], "placeholder")).toBeNull();
  });

  it("shows the interim illustration when the admin chose it", () => {
    expect(resolveDisplayPortrait([illustration], "illustration")).toEqual({
      url: "illustration.webp",
      kind: "interim_illustration",
    });
  });

  it("shows the real photograph when the admin chose it", () => {
    expect(resolveDisplayPortrait([photo, illustration], "photo")).toEqual({
      url: "photo.jpg",
      kind: "interim_photo",
    });
  });

  it("lets original student artwork take precedence over any interim portrait", () => {
    expect(resolveDisplayPortrait([illustration, original], "illustration")).toEqual({
      url: "original.jpg",
      kind: "original",
    });
    expect(resolveDisplayPortrait([photo, original], "photo")?.kind).toBe("original");
  });

  it("falls back to the placeholder when the chosen interim image is missing", () => {
    expect(resolveDisplayPortrait([photo], "illustration")).toBeNull();
  });

  it("uses the newest interim image of the chosen kind", () => {
    const older = { ...illustration, image_url: "old.webp", created_at: "2026-12-01T00:00:00Z" };
    const newer = { ...illustration, image_url: "new.webp", created_at: "2026-12-10T00:00:00Z" };
    expect(resolveDisplayPortrait([older, newer], "illustration")?.url).toBe("new.webp");
  });
});
