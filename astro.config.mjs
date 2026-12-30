import { defineConfig, fontProviders } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import sitemap from "@astrojs/sitemap";

export default defineConfig({
  output: "static",
  site: "https://japicraft.com",
  vite: {
    plugins: [tailwindcss()],
  },
  integrations: [sitemap()],
  fonts: [
    {
      provider: fontProviders.google(),
      name: "Space Grotesk",
      cssVariable: "--font-space-grotesk",
      weights: ["300 700"],
      styles: ["normal"],
      subsets: ["latin", "latin-ext"],
    },
  ],
});
