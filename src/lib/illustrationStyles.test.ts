import { describe, expect, it } from "vitest";
import { getIllustrationPrompt } from "../../supabase/functions/interim-portrait/illustrationStyles";

describe("interim illustration styles", () => {
  it("keeps watercolor as the default", () => {
    expect(getIllustrationPrompt()).toBe(getIllustrationPrompt("watercolor"));
    expect(getIllustrationPrompt()).toContain("hand-painted watercolor");
  });
  it("uses charcoal on ivory paper rather than cardboard", () => {
    const prompt = getIllustrationPrompt("charcoal");
    expect(prompt).toContain("hand-drawn charcoal");
    expect(prompt).toContain("never cardboard");
    expect(prompt).toContain("eyes, nose and lips");
    expect(prompt).not.toBe(getIllustrationPrompt("watercolor"));
  });
});