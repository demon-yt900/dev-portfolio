import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DEV — Ultimate Technology Ecosystem",
    short_name: "DEV Ecosystem",
    description:
      "A portfolio and local-first workshop: developer tools, binary art, code playground, AI lab, canvas universe, creative utilities, API lab, terminal and engineering notes.",
    start_url: "/ecosystem",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#fff7ea",
    theme_color: "#ff6b1a",
    categories: ["developer", "productivity", "utilities"],
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      { name: "Tools", url: "/tools" },
      { name: "Binary Studio", url: "/studio" },
      { name: "Playground", url: "/playground" },
      { name: "AI Lab", url: "/ai" },
    ],
  };
}
