import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

// "App UI, not browser UI" (see CLAUDE.md): the dashboard and the affiliate area use the app's own
// controls, never the browser's. The shared replacements live in src/components/ui (outside these
// globs), so they may use the native elements they wrap.
const APP_UI_FILES = [
  "src/app/admin/**/*.{js,jsx}",
  "src/components/admin/**/*.{js,jsx}",
  "src/app/affiliate/**/*.{js,jsx}",
  "src/components/affiliate/**/*.{js,jsx}",
];
const NATIVE_PICKER = "/^(date|time|datetime-local|color)$/";

const eslintConfig = defineConfig([
  ...nextVitals,
  {
    files: ["src/**/*.{js,jsx,mjs}"],
    rules: {
      // window.alert / confirm / prompt: use confirmDialog() (src/components/ui/confirm-dialog.js) and react-hot-toast.
      "no-alert": "error",
    },
  },
  {
    files: APP_UI_FILES,
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "JSXOpeningElement[name.name='select']",
          message: "Use ThemedSelect (src/components/ui/ThemedSelect.js), not a native <select>.",
        },
        {
          selector: `JSXOpeningElement[name.name='input'] > JSXAttribute[name.name='type'][value.value=${NATIVE_PICKER}]`,
          message: "Use DatePicker / TimePicker / DateTimePicker / ColorPicker (src/components/ui), not a native date/time/colour input.",
        },
        {
          selector: `JSXOpeningElement[name.name='input'] > JSXAttribute[name.name='type'] > JSXExpressionContainer > Literal[value=${NATIVE_PICKER}]`,
          message: "Use DatePicker / TimePicker / DateTimePicker / ColorPicker (src/components/ui), not a native date/time/colour input.",
        },
        {
          selector: "JSXAttribute[name.name='target'][value.value='_blank']",
          message: "Open our own pages/files with openPreview / <PreviewLink> (src/components/ui/preview-panel.js). A third-party site that cannot be framed uses <OffsiteLink> with a comment saying why.",
        },
        {
          selector: "JSXAttribute[name.name='target'] > JSXExpressionContainer > Literal[value='_blank']",
          message: "Open our own pages/files with openPreview / <PreviewLink> (src/components/ui/preview-panel.js). A third-party site that cannot be framed uses <OffsiteLink> with a comment saying why.",
        },
        {
          selector: "CallExpression[callee.object.name='window'][callee.property.name='open']",
          message: "Use openPreview() for our own URLs, downloadUrl() / printUrl() for files, or openExternal() (src/components/ui/OffsiteLink.js) for a third-party site that cannot be framed.",
        },
      ],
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
