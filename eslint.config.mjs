import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import nominara from "./eslint-rules/measured-floor.mjs";

export default tseslint.config(
  { ignores: [".next/**", ".next-portal/**", "node_modules/**", "next-env.d.ts", "playwright-report/**", "test-results/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // STORY-116 D2/D3: the Attribution section never words a causal claim and never scales a count. Copy lives in lib/copy/metrics.ts.
    files: ["components/attribution/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "Literal[value=/\\b(caused|causes|because of|led to|drove|driven by|resulted in)\\b/i]", message: "Causal phrasing is forbidden: correlation only (NFR-ANL-05)." },
        { selector: "JSXText[value=/\\b(caused|causes|because of|led to|drove|driven by|resulted in)\\b/i]", message: "Causal phrasing is forbidden: correlation only (NFR-ANL-05)." },
        { selector: "Identifier[name=/estimated_total|extrapolat|strip(ping)?_?rate|scale_?up|gross_?up/i]", message: "No count in this section is scaled or estimated (NFR-ANL-09)." },
      ],
    },
  },
  {
    // STORY-116 AC13: every figure renders inside the MeasuredFloor frame, which renders the shared caveat. A rule, not a convention.
    files: ["components/attribution/**/*.{ts,tsx}"],
    plugins: { nominara },
    rules: { "nominara/measured-floor": "error" },
  },
);
