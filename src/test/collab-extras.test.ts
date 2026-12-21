import { describe, expect, it } from "vitest";
import { commentQuote, locateComment, threads, type ProjectComment } from "../services/comments";
import { PEER_TIMEOUT, people, prunePeers, updatePeers } from "../services/presence";
import {
  BEFORE_RESTORE,
  autoVersionDue,
  diffLines,
  restoreVersion,
  restoredFiles,
  textFiles,
} from "../services/versions";

describe("comments", () => {
  const text = ["\\section{Einleitung}", "Erster Satz.", "Die Hypothese lautet H1.", "Schluss."].join("\n");

  it("keeps a comment at its place when lines are added above it", () => {
    expect(locateComment(text, 3, "Die Hypothese lautet H1.")).toBe(3);
    const moved = `Neue Zeile\nNoch eine\n${text}`;
    expect(locateComment(moved, 3, "Die Hypothese lautet H1.")).toBe(5);
  });

  it("picks the nearest line when the quoted text appears twice", () => {
    const twice = ["x", "gleich", "y", "y", "y", "gleich"].join("\n");
    expect(locateComment(twice, 5, "gleich")).toBe(6);
    expect(locateComment(twice, 1, "gleich")).toBe(2);
  });

  it("stays at the old line number when the quoted text was rewritten", () => {
    expect(locateComment(text, 3, "gibt es nicht mehr")).toBe(3);
    expect(locateComment(text, 99, "gibt es nicht mehr")).toBe(4);
  });

  it("quotes the first selected line, or the whole line without a selection", () => {
    expect(commentQuote("  Hypothese \nzweite Zeile", "Die Hypothese lautet H1.")).toBe("Hypothese");
    expect(commentQuote("", "  Die Hypothese lautet H1.  ")).toBe("Die Hypothese lautet H1.");
  });

  it("groups answers under their comment", () => {
    const base = { author_id: "u", author_name: "A", file: "main.tex", line: 1, quote: "", resolved_at: null, created_at: "" };
    const list: ProjectComment[] = [
      { ...base, id: "1", parent_id: null, body: "Frage" },
      { ...base, id: "2", parent_id: "1", body: "Antwort" },
      { ...base, id: "3", parent_id: null, body: "Zweite" },
    ];
    const result = threads(list);
    expect(result.map((thread) => thread.id)).toEqual(["1", "3"]);
    expect(result[0]?.replies.map((reply) => reply.body)).toEqual(["Antwort"]);
  });
});

describe("presence", () => {
  const message = (client: string, state: Record<string, unknown> = {}) => ({
    user_id: `user-${client}`,
    name: `Person ${client}`,
    state: { client, file: "main.tex", line: 4, col: 2, toLine: 4, toCol: 7, ...state },
  });

  it("shows other tabs, ignores this tab and removes a tab that says goodbye", () => {
    let { peers } = updatePeers([], message("a"), "me", 1000);
    peers = updatePeers(peers, message("me"), "me", 1000).peers;
    expect(peers.map((peer) => peer.client)).toEqual(["a"]);
    expect(peers[0]).toMatchObject({ name: "Person a", file: "main.tex", line: 4, toCol: 7 });
    peers = updatePeers(peers, message("a", { bye: true }), "me", 2000).peers;
    expect(peers).toEqual([]);
  });

  it("notices a newcomer who asks who is here", () => {
    expect(updatePeers([], message("a", { hello: true }), "me", 0).hello).toBe(true);
    expect(updatePeers([], message("a"), "me", 0).hello).toBe(false);
  });

  it("drops people who were not heard from for 40 seconds", () => {
    const { peers } = updatePeers([], message("a"), "me", 0);
    expect(prunePeers(peers, PEER_TIMEOUT - 1)).toHaveLength(1);
    expect(prunePeers(peers, PEER_TIMEOUT)).toHaveLength(0);
  });

  it("lists a person with two tabs once", () => {
    let { peers } = updatePeers([], message("a"), "me", 0);
    peers = updatePeers(peers, { ...message("b"), user_id: "user-a" }, "me", 0).peers;
    expect(peers).toHaveLength(2);
    expect(people(peers)).toHaveLength(1);
  });
});

describe("versions", () => {
  const png = "data:image/png;base64,AAAA";

  it("takes an automatic version at most every 10 minutes", () => {
    const last = "2026-12-21T08:00:00.000Z";
    const at = (minutes: number) => Date.parse(last) + minutes * 60_000;
    expect(autoVersionDue(null, at(0))).toBe(true);
    expect(autoVersionDue(last, at(9.9))).toBe(false);
    expect(autoVersionDue(last, at(10))).toBe(true);
  });

  it("keeps images out of versions and leaves today's images when going back", () => {
    expect(textFiles({ "main.tex": "a", "bild.png": png })).toEqual({ "main.tex": "a" });
    expect(
      restoredFiles({ "main.tex": "neu", "extra.tex": "x", "bild.png": png }, { "main.tex": "alt" }),
    ).toEqual({ "main.tex": "alt", "bild.png": png });
  });

  it("saves the current state before restoring, and restores nothing when that fails", async () => {
    const steps: string[] = [];
    const options = { projectId: "p", title: "T", current: { "main.tex": "jetzt" }, versionId: "v" };
    const load = async () => {
      steps.push("load");
      return { "main.tex": "damals" };
    };
    const files = await restoreVersion(options, {
      save: async (_project, _title, current, label) => {
        steps.push(`save:${label}:${current["main.tex"]}`);
        return { id: "b", label: label ?? "", author_name: "", created_at: "" };
      },
      load,
    });
    expect(steps).toEqual([`save:${BEFORE_RESTORE}:jetzt`, "load"]);
    expect(files).toEqual({ "main.tex": "damals" });

    steps.length = 0;
    await expect(restoreVersion(options, { save: async () => null, load })).rejects.toThrow();
    expect(steps).toEqual([]);
  });

  it("shows what a version had and what is there now", () => {
    expect(diffLines("a\nb\nc", "a\nx\nc")).toEqual([
      { type: "same", text: "a" },
      { type: "del", text: "b" },
      { type: "add", text: "x" },
      { type: "same", text: "c" },
    ]);
  });
});
