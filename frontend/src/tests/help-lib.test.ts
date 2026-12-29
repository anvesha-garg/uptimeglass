import { describe, expect, it } from "vitest";

import { SECTIONS, TERMS } from "../lib/help";

describe("help content", () => {
  it("gives every term a title and a text", () => {
    for (const [id, term] of Object.entries(TERMS)) {
      expect(term.title, id).not.toBe("");
      expect(term.text.length, id).toBeGreaterThan(20);
    }
  });

  it("only links terms to sections that exist", () => {
    const ids = new Set(SECTIONS.map((section) => section.id));
    for (const [id, term] of Object.entries(TERMS)) {
      const section = "section" in term ? term.section : undefined;
      if (section) expect(ids.has(section), `${id} -> ${section}`).toBe(true);
    }
  });

  it("has unique section ids", () => {
    const ids = SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
