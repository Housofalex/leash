// Rewrites on-screen text for text-to-speech: codes are left out, numbers are spelled out.
// The written text in the app is never changed; only what is sent to the voice.

export const CHECK_ADDRESS = "Please check that the wallet address is correct, then confirm.";

const B58 = "1-9A-HJ-NP-Za-km-z";
const URL_RE = /\bhttps?:\/\/\S+/gi;
const FULL_ADDRESS_RE = new RegExp(`(?<![${B58}])[${B58}]{32,88}(?![${B58}])`, "g");
const SHORT_ADDRESS_RE = new RegExp(`(?<![${B58}])[${B58}]{2,8}(?:…|\\.{3})[${B58}]{2,8}(?![${B58}])`, "g");
const INVOICE_RE = /,?\s*\b(?:invoice|inv\.?)\s*(?:number|no\.?|#)?\s*:?\s*#?[A-Z0-9][A-Z0-9-]*\d[A-Z0-9-]*/gi;
const LABELED_CODE_RE = /\b(?:signature|tx|transaction id|reference|ref\.?|id)\s*:?\s*[A-Za-z0-9_-]{6,}/gi;
// Any other long code: letters and digits mixed (optionally with dashes), or a hex string.
const MIXED_CODE_RE = /\b(?=[A-Za-z0-9-]*\d)(?=[A-Za-z0-9-]*[A-Za-z])[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+\b|\b(?=\w*\d)(?=\w*[A-Za-z])[A-Za-z0-9]{10,}\b|\b0x[0-9a-f]{6,}\b/gi;

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
  "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const SCALES: [bigint, string][] = [[BigInt(1e12), "trillion"], [BigInt(1e9), "billion"], [BigInt(1e6), "million"], [BigInt(1e3), "thousand"]];

function under1000(n: number): string {
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) parts.push(TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : ""));
  else if (n > 0 || parts.length === 0) parts.push(ONES[n]);
  return parts.join(" ");
}

/** Spells out a non-negative integer given as digits: "1250" -> "one thousand two hundred fifty". */
export function integerWords(digits: string): string {
  let n = BigInt(digits);
  if (n === BigInt(0)) return "zero";
  const parts: string[] = [];
  for (const [size, name] of SCALES) {
    if (n >= size) {
      parts.push(`${integerWords((n / size).toString())} ${name}`);
      n %= size;
    }
  }
  if (n > BigInt(0)) parts.push(under1000(Number(n)));
  return parts.join(" ");
}

/** "0.01" -> "zero point zero one"; "12.5" -> "twelve point five". */
export function numberWords(value: string): string {
  const [whole, frac] = value.replace(/,/g, "").split(".");
  const head = integerWords(whole || "0");
  const tail = frac?.replace(/0+$/, "");
  return tail ? `${head} point ${[...tail].map((d) => ONES[Number(d)]).join(" ")}` : head;
}

function spellNumbers(text: string): string {
  return text
    .replace(/\b0?\.50*\s*SOL\b/g, "half a SOL")
    .replace(/(\d+(?:\.\d+)?)\s*h\b/g, (_, n: string) => `${n} ${n === "1" ? "hour" : "hours"}`)
    .replace(/(\d+(?:\.\d+)?)\s*%/g, "$1 percent")
    .replace(/(?<![\w.])(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?![\w])|(?<![\w.])\.\d+(?![\w])/g, (m) => numberWords(m));
}

/** Text to send to the voice. Returns the input's meaning without codes, with numbers in words. */
export function toSpeech(text: string): string {
  let out = text.replace(URL_RE, "the link");

  let removedAddress = false;
  const dropAddress = () => {
    removedAddress = true;
    return "\u0000";
  };
  out = out.replace(FULL_ADDRESS_RE, dropAddress).replace(SHORT_ADDRESS_RE, dropAddress);
  // "to <address>" reads as "to this wallet"; a bare address becomes "this wallet".
  out = out
    .replace(/\b(to|from|at)\s+(?:the\s+)?(?:wallet\s+|address\s+)?\u0000/gi, "$1 this wallet")
    .replace(/(?:\b(?:wallet|address)\s+)?\u0000/gi, "this wallet");

  out = out.replace(INVOICE_RE, "").replace(LABELED_CODE_RE, "").replace(MIXED_CODE_RE, "");

  if (removedAddress) {
    // Replace any "confirm" instruction with the address check, said once at the end.
    const sentences = out.match(/[^.!?]+[.!?]*/g) ?? [];
    out = `${sentences.filter((s) => !/\bconfirm/i.test(s)).join("").trim()} ${CHECK_ADDRESS}`;
  }

  return spellNumbers(out)
    .replace(/\s+([,.!?])/g, "$1")
    .replace(/([,.!?])\1+/g, "$1")
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
