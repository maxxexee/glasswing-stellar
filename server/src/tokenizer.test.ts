import { describe, expect, it } from "vitest";

import { TokenMeter, tokenize } from "./tokenizer.js";

describe("real token meter", () => {
  it("counts BPE tokens, not whitespace words", () => {
    expect(tokenize("Live output from model")).toHaveLength(4);
    expect(tokenize("streaming tokens.")).toHaveLength(4);
    expect(tokenize("Hello \u{1F30D} world \u2014 ok")).toHaveLength(6);
    expect(tokenize("")).toHaveLength(0);
  });

  it("returns one text piece per token that joins back to the text", () => {
    for (const text of ["Live output from model", "Hello \u{1F30D} world \u2014 ok", "  spaced  ", "naïve café"]) {
      const pieces = tokenize(text);
      expect(pieces.join("")).toBe(text);
    }
  });

  it("matches whole-text token counts for every split of streamed deltas", () => {
    const samples = [
      "MPP is a payment protocol. It signs, retries, and gets the answer.",
      "Café naïve a\u{1F680}b trailing word",
    ];
    for (const text of samples) {
      const expected = tokenize(text).length;
      for (let split = 0; split <= text.length; split += 1) {
        const meter = new TokenMeter();
        const pieces = [
          ...meter.push(text.slice(0, split)),
          ...meter.push(text.slice(split)),
          ...meter.flush(),
        ];
        expect(pieces).toHaveLength(expected);
        expect(pieces.join("")).toBe(text);
      }
    }
  });

  it("matches whole-text token counts when text streams one character at a time", () => {
    const text = "Hello \u{1F30D} world \u2014 ok";
    const meter = new TokenMeter();
    const pieces: string[] = [];
    for (const char of text) pieces.push(...meter.push(char));
    pieces.push(...meter.flush());
    expect(pieces).toHaveLength(tokenize(text).length);
    expect(pieces.join("")).toBe(text);
  });
});
