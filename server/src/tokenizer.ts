/** Real BPE token metering over model text, using the OpenAI o200k_base tokenizer. */

import { decode, encode } from "gpt-tokenizer";

const REPLACEMENT_CHAR = "\uFFFD";

/**
 * Splits buffered text into a stable prefix and a tail that can still merge
 * with later text. Token boundaries do not cross a whitespace boundary, so the
 * tokenizer result for the prefix stays the same when more text arrives.
 */
export function splitStablePrefix(buffer: string): { stable: string; tail: string } {
  const trailingSpace = /\s+$/.exec(buffer);
  if (trailingSpace) {
    return { stable: buffer.slice(0, -trailingSpace[0].length), tail: trailingSpace[0] };
  }
  const lastBoundary = buffer.search(/\s+\S*$/);
  if (lastBoundary === -1) return { stable: "", tail: buffer };
  return { stable: buffer.slice(0, lastBoundary), tail: buffer.slice(lastBoundary) };
}

/**
 * Counts real tokens while text streams in. Each emitted item is the text of
 * one token. A token that ends in the middle of a UTF-8 character emits an
 * empty string until the next token completes the character.
 */
export class TokenMeter {
  private buffered = "";
  private emittedTokens = 0;
  private emittedTextLength = 0;

  /** Adds a text delta and returns one text piece per newly complete token. */
  push(delta: string): string[] {
    this.buffered += delta;
    const { stable } = splitStablePrefix(this.buffered);
    return this.emit(stable);
  }

  /** Flushes the remaining text as token pieces when the stream ends. */
  flush(): string[] {
    const pieces = this.emit(this.buffered);
    this.buffered = "";
    return pieces;
  }

  private emit(text: string): string[] {
    const ids = encode(text);
    if (ids.length <= this.emittedTokens) return [];
    const pieces: string[] = [];
    for (let count = this.emittedTokens + 1; count <= ids.length; count += 1) {
      const prefix = decode(ids.slice(0, count));
      if (prefix.endsWith(REPLACEMENT_CHAR)) {
        pieces.push("");
        continue;
      }
      pieces.push(prefix.slice(this.emittedTextLength));
      this.emittedTextLength = prefix.length;
    }
    this.emittedTokens = ids.length;
    return pieces;
  }
}

/** Splits complete text into one piece per real token, so the pieces join back to the text. */
export function tokenize(text: string): string[] {
  const meter = new TokenMeter();
  return [...meter.push(text), ...meter.flush()];
}
