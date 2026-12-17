import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ upsert: vi.fn(), remove: vi.fn(), eq: vi.fn(), ids: vi.fn(), from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
import { saveProfileCredits, ProfileCredit } from "./profileCredits";
const journalist: ProfileCredit = { id: "old", club_role_id: "j1", contributor_name: "Original writer", contribution_type: "journalist" };
const artist: ProfileCredit = { id: "artist", club_role_id: "a1", contributor_name: "Original artist", contribution_type: "artist" };
beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockReturnValue({ upsert: mocks.upsert, delete: mocks.remove });
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.remove.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ in: mocks.ids });
  mocks.ids.mockResolvedValue({ error: null });
});
describe("profile credits", () => {
  it("attributes a standalone profile to selected creators, not the uploader", async () => {
    await saveProfileCredits("new-profile", [], [journalist, artist]);
    expect(mocks.upsert.mock.calls[0][0]).toEqual([
      { profile_id: "new-profile", club_role_id: "j1", contributor_name: "Original writer", contribution_type: "journalist" },
      { profile_id: "new-profile", club_role_id: "a1", contributor_name: "Original artist", contribution_type: "artist" },
    ]);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("replaces the journalist without touching the artist or photographer", async () => {
    const photographer: ProfileCredit = { ...artist, id: "photo", contribution_type: "photographer" };
    const replacement: ProfileCredit = { ...journalist, id: undefined, club_role_id: "j2", contributor_name: "Different writer" };
    await saveProfileCredits("p", [journalist, artist, photographer], [replacement, artist, photographer]);
    expect(mocks.upsert.mock.calls[0][0]).toHaveLength(1);
    expect(mocks.ids).toHaveBeenCalledWith("id", ["old"]);
    expect(mocks.eq).toHaveBeenCalledWith("profile_id", "p");
  });
  it("allows clearing credits", async () => {
    await saveProfileCredits("p", [journalist, artist], []);
    expect(mocks.upsert).not.toHaveBeenCalled();
    expect(mocks.ids).toHaveBeenCalledWith("id", ["old", "artist"]);
  });
  it("keeps old credits when a replacement fails", async () => {
    mocks.upsert.mockResolvedValue({ error: new Error("denied") });
    await expect(saveProfileCredits("p", [journalist], [artist])).rejects.toThrow("denied");
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("does not delete an upserted credit when only the membership changes", async () => {
    await saveProfileCredits("p", [journalist], [{ ...journalist, club_role_id: "new-membership" }]);
    expect(mocks.upsert).toHaveBeenCalled();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});