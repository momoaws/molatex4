import { describe, expect, it } from "vitest";
import { inviteEmail, type ProjectData } from "../services/cloud";
import {
  MESSAGES_PART,
  TITLE_PART,
  baseFromDirtyParts,
  changedParts,
  mergeProject,
  mergeText,
} from "../services/collab";

const project = (files: Record<string, string>, over: Partial<ProjectData> = {}): ProjectData => ({
  title: "Paper",
  files,
  active: "main.tex",
  messages: [],
  ...over,
});

describe("invitations", () => {
  it("accepts an address in any case and stores it in lower case", () => {
    expect(inviteEmail("  Anna@Beispiel.DE ", "ich@beispiel.de", [])).toEqual({
      email: "anna@beispiel.de",
    });
  });

  it("refuses invalid addresses, the own address and people already invited", () => {
    expect(inviteEmail("anna", "ich@beispiel.de", [])).toHaveProperty("error");
    expect(inviteEmail("ICH@beispiel.de", "ich@beispiel.de", [])).toHaveProperty("error");
    expect(inviteEmail("anna@beispiel.de", "ich@beispiel.de", ["anna@beispiel.de"])).toHaveProperty(
      "error",
    );
  });
});

describe("working together on one project", () => {
  const base = project({ "main.tex": "a\nb\nc\nd\ne", "refs.bib": "x" });

  it("keeps both people's changes when they edit different files", () => {
    const local = project({ ...base.files, "main.tex": "a\nb\nc\nd\nE" });
    const remote = project({ ...base.files, "refs.bib": "y" });
    const { merged, conflicts, pending } = mergeProject(base, local, remote);
    expect(merged.files).toEqual({ "main.tex": "a\nb\nc\nd\nE", "refs.bib": "y" });
    expect(conflicts).toEqual([]);
    expect(pending.files).toBe(true);
  });

  it("keeps both people's changes in different places of the same file", () => {
    expect(mergeText("a\nb\nc\nd\ne", "A\nb\nc\nd\ne", "a\nb\nc\nd\ne\nf")).toBe("A\nb\nc\nd\ne\nf");
    expect(mergeText("a\nb\nc\nd\ne", "a\nb\nc\nD\ne", "a\nX\nb\nc\nd\ne")).toBe("a\nX\nb\nc\nD\ne");
  });

  it("keeps the own version and reports the file when both changed the same lines", () => {
    expect(mergeText("a\nb\nc", "a\nB1\nc", "a\nB2\nc")).toBeNull();
    const { merged, conflicts } = mergeProject(
      base,
      project({ ...base.files, "refs.bib": "mine" }),
      project({ ...base.files, "refs.bib": "theirs" }),
    );
    expect(merged.files["refs.bib"]).toBe("mine");
    expect(conflicts).toEqual(["refs.bib"]);
  });

  it("takes the other person's version without saving again when nothing changed locally", () => {
    const remote = project({ ...base.files, "neu.tex": "n" }, { title: "Neuer Titel" });
    const { merged, pending } = mergeProject(base, base, remote);
    expect(merged.files).toBe(remote.files);
    expect(merged.title).toBe("Neuer Titel");
    expect(pending).toEqual({ files: false, messages: false, title: false });
  });

  it("follows deletions and additions from both sides", () => {
    const local = project({ "main.tex": base.files["main.tex"] ?? "", "mine.tex": "m" });
    const remote = project({ ...base.files, "theirs.tex": "t" });
    expect(Object.keys(mergeProject(base, local, remote).merged.files).sort()).toEqual([
      "main.tex",
      "mine.tex",
      "theirs.tex",
    ]);
  });

  it("keeps the open file of each person and their own unsent chat", () => {
    const chat = [{ role: "user" as const, content: "Frage" }];
    const local = project(base.files, { active: "refs.bib", messages: chat });
    const remote = project(base.files, { active: "main.tex" });
    const { merged, pending } = mergeProject(base, local, remote);
    expect(merged.active).toBe("refs.bib");
    expect(merged.messages).toBe(chat);
    expect(pending.messages).toBe(true);
  });

  it("after a reload keeps only the parts that were changed locally", () => {
    const local = project({ "main.tex": "mine", "refs.bib": "x" }, { title: "Mein Titel" });
    const remote = project({ "main.tex": "theirs", "refs.bib": "y" }, { title: "Ihr Titel" });
    const rebuilt = baseFromDirtyParts(local, remote, ["main.tex"]);
    const { merged } = mergeProject(rebuilt, local, remote);
    expect(merged.files).toEqual({ "main.tex": "mine", "refs.bib": "y" });
    expect(merged.title).toBe("Ihr Titel");
    const everything = mergeProject(baseFromDirtyParts(local, remote, undefined), local, remote);
    expect(everything.merged.files).toEqual(local.files);
  });

  it("lists exactly the parts that differ from the last saved state", () => {
    const local = project({ ...base.files, "refs.bib": "z" }, { title: "T2", messages: [] });
    expect(changedParts(base, local).sort()).toEqual(["refs.bib", TITLE_PART, MESSAGES_PART].sort());
    expect(changedParts(base, base)).toEqual([]);
  });
});
