export type EcoModule = {
  slug: string;
  href: string;
  title: string;
  kicker: string;
  description: string;
  icon: string;
  status: "live" | "local" | "config";
  tags: string[];
  accent: "orange" | "cyan" | "lime" | "violet" | "pink";
};

export const ECO_MODULES: EcoModule[] = [
  {
    slug: "tools",
    href: "/tools",
    title: "Developer Tools",
    kicker: "20 utilities",
    description:
      "A searchable workbench for JSON, JWT, hashes, regex, colours, diffs, text and more. Everything runs locally.",
    icon: "⌘",
    status: "local",
    tags: ["JSON", "JWT", "Regex", "Hash", "Diff"],
    accent: "orange",
  },
  {
    slug: "studio",
    href: "/studio",
    title: "Binary Art Studio",
    kicker: "Signature lab",
    description:
      "Turn photos into binary portraits, ASCII art or matrix rain. Tune, animate and export PNG, SVG or TXT.",
    icon: "01",
    status: "local",
    tags: ["Canvas", "ASCII", "Matrix", "SVG"],
    accent: "cyan",
  },
  {
    slug: "playground",
    href: "/playground",
    title: "Code Playground",
    kicker: "Sandboxed",
    description:
      "HTML, CSS and JavaScript with a live preview, console bridge, templates and one-file export.",
    icon: "{ }",
    status: "local",
    tags: ["HTML", "CSS", "JS", "Sandbox"],
    accent: "lime",
  },
  {
    slug: "ai",
    href: "/ai",
    title: "AI Laboratory",
    kicker: "Gemini · 20/day",
    description:
      "Dev's official portfolio assistant. Ask about his projects, skills and this website; Google Gemini answers from a verified knowledge base with 20 questions per visitor per day.",
    icon: "✦",
    status: "config",
    tags: ["Gemini", "Portfolio", "Streaming", "Quota"],
    accent: "violet",
  },
  {
    slug: "universe",
    href: "/universe",
    title: "3D Universe",
    kicker: "Interactive",
    description:
      "A canvas-rendered galaxy and solar system with pointer parallax, exploration mode and sound.",
    icon: "◉",
    status: "local",
    tags: ["Canvas", "Galaxy", "Planets", "Motion"],
    accent: "pink",
  },
  {
    slug: "creative",
    href: "/creative",
    title: "Creative Studio",
    kicker: "Image + colour",
    description:
      "Resize, compress and convert images, extract palettes, build gradients and shadows, make favicons and scan QR codes.",
    icon: "◈",
    status: "local",
    tags: ["Image", "Palette", "Favicon", "QR"],
    accent: "orange",
  },
  {
    slug: "api-lab",
    href: "/api-lab",
    title: "API Testing Lab",
    kicker: "SSRF-guarded",
    description:
      "Send REST requests through a guarded proxy, inspect status, timing, headers and generate cURL.",
    icon: "⇄",
    status: "live",
    tags: ["REST", "Headers", "cURL", "Security"],
    accent: "cyan",
  },
  {
    slug: "dashboard",
    href: "/dashboard",
    title: "Command Center",
    kicker: "Real data only",
    description:
      "Project status, verified GitHub stats, local tool usage, favourites and honest system health.",
    icon: "▦",
    status: "live",
    tags: ["GitHub", "Usage", "Health", "Projects"],
    accent: "lime",
  },
  {
    slug: "terminal",
    href: "/terminal",
    title: "Interactive Terminal",
    kicker: "Safe simulation",
    description:
      "A browser-only terminal with commands, history, suggestions, themes and a few easter eggs.",
    icon: ">_",
    status: "local",
    tags: ["Commands", "History", "Theme"],
    accent: "violet",
  },
  {
    slug: "knowledge",
    href: "/knowledge",
    title: "Knowledge Hub",
    kicker: "Engineering notes",
    description:
      "Practical articles on browser image processing, SSRF, sandboxing, streaming AI and fast tool UIs.",
    icon: "◇",
    status: "local",
    tags: ["Articles", "Search", "Categories"],
    accent: "pink",
  },
  {
    slug: "qr",
    href: "/qr",
    title: "QR Photo Studio",
    kicker: "Share a photo",
    description:
      "Upload a photo, get a downloadable QR and a share page. Anyone who scans it sees the photo.",
    icon: "▦",
    status: "live",
    tags: ["QR", "Upload", "Share"],
    accent: "orange",
  },
  {
    slug: "settings",
    href: "/settings",
    title: "Personalisation",
    kicker: "Your setup",
    description:
      "Themes, accents, language, reduced motion, high contrast, shortcuts, PWA install and local data controls.",
    icon: "⚙",
    status: "local",
    tags: ["Theme", "A11y", "PWA", "Data"],
    accent: "cyan",
  },
];

export const ECO_PRIMARY_LINKS = [
  { href: "/tools", label: "Tools" },
  { href: "/studio", label: "Studio" },
  { href: "/playground", label: "Playground" },
  { href: "/ai", label: "AI Lab" },
  { href: "/universe", label: "Universe" },
];

export const ECO_SECONDARY_LINKS = [
  { href: "/creative", label: "Creative Studio" },
  { href: "/api-lab", label: "API Lab" },
  { href: "/terminal", label: "Terminal" },
  { href: "/knowledge", label: "Knowledge" },
  { href: "/dashboard", label: "Command Center" },
  { href: "/qr", label: "QR Photo Studio" },
  { href: "/settings", label: "Settings" },
];

export const ECO_STATS = [
  { value: "12", label: "modules" },
  { value: "20", label: "dev tools" },
  { value: "100%", label: "local processing" },
  { value: "0", label: "tracking scripts" },
];
