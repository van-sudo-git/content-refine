import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import InterimPortraitEditor from "./InterimPortraitEditor";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
afterEach(cleanup);

describe("illustration style selection", () => {
  it("defaults to watercolor and sends charcoal only after selection and renewed consent", async () => {
    invoke.mockImplementation(async (_name, { body }) => ({
      error: null,
      data: body.action === "status" ? {
        mode: "placeholder", hasOriginalPortrait: false, interimImage: null,
        preview: { generationId: "preview", referencePath: "profile/reference.jpg", previewUrl: null },
      } : { generationId: "next", referencePath: "profile/reference.jpg", previewUrl: null },
    }));
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <InterimPortraitEditor profileId="profile" personName="Test Person" hasOriginalPortrait={false} />
    </QueryClientProvider>);
    const watercolor = await screen.findByRole("radio", { name: "Watercolor" });
    expect(watercolor).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("radio", { name: "Charcoal sketch" }));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith("interim-portrait", {
      body: { action: "generate", profileId: "profile", referencePath: "profile/reference.jpg", style: "charcoal", consentConfirmed: true },
    }));
  });
});