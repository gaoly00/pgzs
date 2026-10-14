import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import reactPlugin from "eslint-plugin-react";
import reactHooksPlugin from "eslint-plugin-react-hooks";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    plugins: {
      react: reactPlugin,
      "react-hooks": reactHooksPlugin,
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-require-imports": "warn",
      "@typescript-eslint/ban-ts-comment": "warn",
      "react/no-unescaped-entities": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/refs": "warn",
    },
  },
  {
    files: ["src/app/**/*.tsx", "src/components/**/*.tsx"],
    rules: {
      /* ============================================================
         SmartVal UI 防漂移规则
         详见 UI_GUIDELINES.md
         ============================================================ */

      // 禁止在 className 中使用 Tailwind 调色板色（text-blue-600, bg-slate-100 等）
      // 必须使用语义 token（text-primary, bg-muted, text-success 等）
      // 例外：globals.css 定义 token 时允许
      "no-restricted-syntax": [
        "warn",
        {
          // 匹配 className="...text-red-500..." 等调色板色
          selector:
            "Literal[raw=/\\b(text|bg|border|ring|from|to|via|shadow|fill|stroke)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone)-(50|100|200|300|400|500|600|700|800|900|950)\\b/]",
          message:
            "禁止使用 Tailwind 调色板色（如 text-blue-600）。请使用语义 token：text-primary / text-muted-foreground / text-success / text-warning / text-destructive / bg-muted / bg-accent / bg-info-soft 等。详见 UI_GUIDELINES.md。",
        },
      ],
    },
  },
]);

export default eslintConfig;
