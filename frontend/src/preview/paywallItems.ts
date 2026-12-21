/** Pre-made demo items for the standalone paywall preview. */

export const ITEM_PRICE_USDC = "0.002";
export const ITEM_UNITS = 20_000n;

export type PreviewPaywallItem = {
  id: string;
  label: string;
  detail: string;
  mimeType: string;
  content: string;
};

const FLOW_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 420"
  role="img" aria-label="MPP payment flow diagram">
<rect width="720" height="420" rx="18" fill="#f8fafd"/>
<rect x="0.5" y="0.5" width="719" height="419" rx="17.5" fill="none" stroke="#e8edf4"/>
<g font-family="Inter, Arial, sans-serif" fill="#111827">
<text x="36" y="52" font-size="20" font-weight="600">MPP payment flow on Stellar</text>
<text x="36" y="76" font-size="13" fill="#5f6672">One 402 quote, one signed proof, one delivery.</text>
</g>
<g font-family="Inter, Arial, sans-serif">
<rect x="36" y="128" width="146" height="92" rx="12" fill="#ffffff" stroke="#dbe3f0"/>
<text x="54" y="160" font-size="13" font-weight="600" fill="#111827">1. 402 quote</text>
<text x="54" y="182" font-size="11.5" fill="#5f6672">price and payTo</text>
<text x="54" y="200" font-size="11.5" fill="#5f6672">paymentId</text>
<rect x="206" y="128" width="146" height="92" rx="12" fill="#ffffff" stroke="#dbe3f0"/>
<text x="224" y="160" font-size="13" font-weight="600" fill="#111827">2. Pay</text>
<text x="224" y="182" font-size="11.5" fill="#5f6672">sign a proof</text>
<text x="224" y="200" font-size="11.5" fill="#5f6672">within the limit</text>
<rect x="376" y="128" width="146" height="92" rx="12" fill="#eef2ff" stroke="#b9c6ff"/>
<text x="394" y="160" font-size="13" font-weight="600" fill="#111827">3. Verify</text>
<text x="394" y="182" font-size="11.5" fill="#5f6672">limits and</text>
<text x="394" y="200" font-size="11.5" fill="#5f6672">channel budget</text>
<rect x="546" y="128" width="146" height="92" rx="12" fill="#ffffff" stroke="#dbe3f0"/>
<text x="564" y="160" font-size="13" font-weight="600" fill="#111827">4. Deliver</text>
<text x="564" y="182" font-size="11.5" fill="#5f6672">one item and</text>
<text x="564" y="200" font-size="11.5" fill="#5f6672">a receipt</text>
</g>
<g stroke="#3b5bfd" stroke-width="2" fill="none">
<line x1="186" y1="174" x2="198" y2="174"/><path d="M197 168l7 6-7 6" stroke-linecap="round" stroke-linejoin="round"/>
<line x1="356" y1="174" x2="368" y2="174"/><path d="M367 168l7 6-7 6" stroke-linecap="round" stroke-linejoin="round"/>
<line x1="526" y1="174" x2="538" y2="174"/><path d="M537 168l7 6-7 6" stroke-linecap="round" stroke-linejoin="round"/>
</g>
<g font-family="Inter, Arial, sans-serif" fill="#5f6672">
<text x="36" y="294" font-size="12.5" font-weight="600" fill="#111827">Fixed price, not metered</text>
<text x="36" y="316" font-size="12">The client pays one price for one delivery. A metered stream uses the</text>
<text x="36" y="334" font-size="12">same 402 flow, then signs one proof per token or per second.</text>
<text x="36" y="388" font-size="10.5" fill="#98a1af">Glasswing demo item. Pre-made SVG, one delivery.
Paid through the gateway channel.</text>
</g>
</svg>
`;

const HEADERS_JSON = JSON.stringify(
  {
    x402Version: 2,
    headers: [
      {
        name: "PAYMENT-REQUIRED",
        direction: "server to client",
        purpose: "Base64 JSON price quote sent with HTTP 402.",
      },
      {
        name: "PAYMENT-SIGNATURE",
        direction: "client to server",
        purpose: "Base64 JSON signed payment payload sent on the retry.",
      },
      {
        name: "PAYMENT-RESPONSE",
        direction: "server to client",
        purpose: "Base64 JSON settlement result sent with the delivery.",
      },
    ],
    note: "Demo reference file. Pre-made. Settlement runs on the gateway channel when a settler is configured.",
  },
  null,
  2,
);

export const PAYWALL_ITEMS: readonly PreviewPaywallItem[] = [
  {
    id: "mpp-flow",
    label: "MPP payment flow diagram",
    detail: "A pre-made SVG image of the 402 quote, signed proof, verify, and deliver steps.",
    mimeType: "image/svg+xml",
    content: FLOW_SVG,
  },
  {
    id: "x402-headers",
    label: "x402 header reference",
    detail: "A pre-made JSON file with the three x402 headers and where each one belongs.",
    mimeType: "application/json",
    content: HEADERS_JSON,
  },
];
