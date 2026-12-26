/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        forest: { DEFAULT: "#0D3B2E", deep: "#08271E" },
        emeraldBrand: { DEFAULT: "#1B6B4F", bright: "#268A66", dark: "#3CA37A" },
        sage: { DEFAULT: "#7FA18C", soft: "#C9DACF" },
        ivory: { DEFAULT: "#F8F6F0", warm: "#EFECE2" },
        moss: "#41634E",
        goldAccent: "#B79B5B",
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "monospace"],
      },
    },
  },
  plugins: [],
};
