import { describe, expect, it } from "vitest";

import {
  USDC_DECIMALS,
  fitsBudget,
  formatUnits,
  parseUnits,
  pricePerItemUnits,
  pricePerTokenUnits,
  tokensFromCommitment,
} from "./metering.js";

describe("USDC fixed point", () => {
  it("parses 0.0001 USDC to 1000 base units", () => {
    expect(parseUnits("0.0001", USDC_DECIMALS)).toBe(1000n);
  });

  it("formats 1000 base units back to 0.0001", () => {
    expect(formatUnits(1000n, USDC_DECIMALS)).toBe("0.0001");
  });

  it("rejects too many decimals", () => {
    expect(() => parseUnits("0.00000001", USDC_DECIMALS)).toThrow(RangeError);
  });

  it("rejects garbage", () => {
    expect(() => parseUnits("1,5", USDC_DECIMALS)).toThrow(RangeError);
  });
});

describe("per-token metering", () => {
  it("counts whole tokens only", () => {
    const price = pricePerTokenUnits("0.0001");
    expect(tokensFromCommitment(5000n, price)).toBe(5n);
    expect(tokensFromCommitment(5499n, price)).toBe(5n);
  });

  it("refuses a zero price", () => {
    expect(() => pricePerTokenUnits("0")).toThrow(RangeError);
  });

  it("prices a fixed price item in base units", () => {
    expect(pricePerItemUnits("0.002")).toBe(20_000n);
    expect(() => pricePerItemUnits("0")).toThrow(RangeError);
  });

  it("checks the session budget in base units", () => {
    const budget = parseUnits("20", USDC_DECIMALS);
    expect(fitsBudget(parseUnits("20", USDC_DECIMALS), budget)).toBe(true);
    expect(fitsBudget(budget + 1n, budget)).toBe(false);
    expect(fitsBudget(-1n, budget)).toBe(false);
  });
});
