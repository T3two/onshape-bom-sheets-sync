import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-inter)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["var(--font-jetbrains-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        surface: {
          DEFAULT: "#ffffff",
          subtle: "#f7f8fa",
          muted: "#f1f3f5",
        },
        line: {
          DEFAULT: "#e2e5ea",
          strong: "#cfd4dc",
        },
        accent: {
          DEFAULT: "#1d4ed8",
          hover: "#1e40af",
          soft: "#eff6ff",
        },
      },
    },
  },
  plugins: [],
};

export default config;
