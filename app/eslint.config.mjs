import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // bn.js "*n" helpers take a plain JS number and throw above 2^26 (~0.067 SOL in lamports).
    // Only allow them with a small literal, e.g. muln(1000); compare BN to BN otherwise.
    rules: {
      "no-restricted-syntax": ["error", {
        selector: "CallExpression[callee.property.name=/^(gtn|ltn|gten|lten|eqn|cmpn|addn|subn|muln|divn|modn|umodn|idivn|iaddn|isubn|imuln|iushln|iushrn)$/]:not([arguments.0.type='Literal'])",
        message: "bn.js *n methods throw for values >= 2^26. Use the BN version (gt, add, ...) with a BN argument.",
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
