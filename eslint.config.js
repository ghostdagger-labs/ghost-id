import eslint from "@eslint/js";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";
import vue from "eslint-plugin-vue";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/target/**",
      "artifacts/**",
      "coverage/**",
      "docs/design/UI/support.js",
      "docs/design/Website/**",
      "eslint.config.js",
      "packages/kaspa/vendor/**"
    ]
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  ...vue.configs["flat/recommended"],
  {
    files: ["**/*.{ts,tsx,vue}"],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: [".vue"]
      },
      globals: {
        ...globals.browser,
        ...globals.node,
        Bun: "readonly"
      }
    },
    rules: {
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/no-explicit-any": "off",
      "vue/multi-word-component-names": "off"
    }
  },
  prettier
);
