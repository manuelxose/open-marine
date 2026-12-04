module.exports = {
  root: true,
  ignorePatterns: [
    "dist",
    "dist-tmp",
    "node_modules",
    "vitest.config.ts"
  ],
  overrides: [
    {
      files: ["*.ts"],
      parser: "@typescript-eslint/parser",
      parserOptions: {
        project: ["tsconfig.app.json", "tsconfig.spec.json", "tsconfig.e2e.json"],
        tsconfigRootDir: __dirname,
        sourceType: "module"
      },
      plugins: ["@typescript-eslint", "@angular-eslint"],
      extends: [
        "eslint:recommended",
        "plugin:@typescript-eslint/recommended",
        "plugin:@angular-eslint/recommended",
        "prettier"
      ],
      rules: {
        "@angular-eslint/component-class-suffix": [
          "error",
          {
            suffixes: ["Component", "Page"]
          }
        ],
        "@angular-eslint/no-empty-lifecycle-method": "warn",
        "@angular-eslint/no-input-rename": "warn",
        "@angular-eslint/no-output-native": "warn",
        "@angular-eslint/no-output-on-prefix": "warn",
        "@typescript-eslint/ban-types": "warn",
        "@typescript-eslint/no-explicit-any": "warn",
        "@typescript-eslint/no-unused-vars": "warn",
        "prefer-const": "warn"
      }
    },
    {
      files: ["src/app/core/**/*.ts","src/app/shared/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ group: ["**/data-access/**","**/state/**","**/features/**","**/layout/**"], message: "core/shared are the foundation tier: they cannot import data-access, state, features or layout." }] }
        ]
      }
    },
    {
      files: ["src/app/data-access/**/*.ts","src/app/state/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ group: ["**/features/**","**/layout/**"], message: "data-access/state cannot import features or layout." }] }
        ]
      }
    },
    {
      files: ["src/app/features/**/*.ts"],
      rules: {
        "no-restricted-imports": [
          "error",
          { patterns: [{ group: ["**/layout/**"], message: "features cannot import layout (the app shell)." }] }
        ]
      }
    },
    {
      files: ["*.html"],
      parser: "@angular-eslint/template-parser",
      plugins: ["@angular-eslint/template"],
      extends: ["plugin:@angular-eslint/template/recommended", "prettier"],
      rules: {
        "@angular-eslint/template/no-negated-async": "warn"
      }
    }
  ]
};
