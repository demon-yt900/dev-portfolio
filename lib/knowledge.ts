export type Article = {
  slug: string;
  title: string;
  summary: string;
  category: "Browser" | "Security" | "AI" | "Performance" | "Design";
  level: "Beginner" | "Intermediate" | "Advanced";
  minutes: number;
  date: string;
  tags: string[];
  body: string;
};

export const ARTICLES: Article[] = [
  {
    slug: "browser-image-processing",
    title: "Processing images in the browser without a server",
    summary:
      "How canvas, FileReader and createImageBitmap let you resize, compress and analyse photos without uploading them anywhere.",
    category: "Browser",
    level: "Intermediate",
    minutes: 7,
    date: "2026-11-18",
    tags: ["canvas", "FileReader", "privacy", "images"],
    body: `## Why local processing wins

Uploading a photo to resize it is a strange trade: the user gives a private file to a server, waits for a round trip, and often pays for bandwidth twice. Modern browsers expose enough of a graphics pipeline to do the work locally.

The pattern is always the same:

1. Read the file into a \`Blob\` URL or an \`ImageBitmap\`.
2. Draw it onto a canvas at the target size.
3. Encode the canvas with \`toBlob\`.
4. Download or display the result.

\`\`\`js
const bitmap = await createImageBitmap(file);
const canvas = document.createElement("canvas");
canvas.width = 1600;
canvas.height = Math.round((bitmap.height / bitmap.width) * 1600);
const ctx = canvas.getContext("2d");
ctx.imageSmoothingQuality = "high";
ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
const blob = await new Promise((resolve) =>
  canvas.toBlob(resolve, "image/webp", 0.82)
);
\`\`\`

## Format matters more than quality

For photographs, WebP at quality 0.8 is usually smaller than JPEG at quality 0.9 with fewer artefacts. PNG is the wrong choice for photos because it is lossless and quickly becomes huge. Use PNG only for transparency, flat colour or screenshots with text.

## Watch the memory ceiling

A 6000 × 4000 photo is 24 million pixels. At four bytes per pixel that is roughly 96 MB in memory before any copy. iOS Safari is aggressive about tab memory, so cap the decoded dimensions before drawing:

\`\`\`js
const max = 4096;
const ratio = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
\`\`\`

## EXIF orientation

Cameras store rotation in EXIF rather than rotating pixels. \`createImageBitmap(file, { imageOrientation: "from-image" })\` handles it in modern browsers; older paths need a library. If portraits come out sideways, this is why.

## When to still use a server

Very large files, HEIC input, video transcoding and heavy batch jobs belong on a server. For a single profile photo or a social card, the browser is faster, cheaper and more private.`,
  },
  {
    slug: "ssrf-guarded-proxy",
    title: "Building an SSRF-guarded request proxy",
    summary:
      "A practical checklist for letting users call public APIs without letting them reach your internal network, cloud metadata or localhost.",
    category: "Security",
    level: "Advanced",
    minutes: 9,
    date: "2026-11-10",
    tags: ["SSRF", "DNS", "security", "proxy"],
    body: `## The threat

Any feature that fetches a user-supplied URL is a server-side request forgery risk. The dangerous targets are rarely obvious:

- \`http://127.0.0.1\` and \`http://localhost\`
- private ranges: \`10.0.0.0/8\`, \`172.16.0.0/12\`, \`192.168.0.0/16\`
- link-local: \`169.254.0.0/16\`, including cloud metadata at \`169.254.169.254\`
- IPv6 loopback, unique-local \`fc00::/7\`, link-local \`fe80::/10\`
- DNS names that resolve to any of the above

Blocking the string is not enough. An attacker can register a hostname that resolves to a private address, or use a redirect from a public URL.

## Validate twice

First validate the URL: scheme must be http or https, no embedded credentials, hostname not obviously local. Then resolve the hostname yourself and check every returned address. Finally pin the connection to the validated IP so DNS cannot change between check and request.

\`\`\`js
const addresses = await dns.promises.lookup(host, { all: true });
if (addresses.some((entry) => isPrivate(entry.address))) {
  throw new Error("Blocked private address");
}
\`\`\`

In Node, a custom \`lookup\` on the request options lets you enforce the same check at connection time.

## Redirects are a second door

A public URL can return \`302 Location: http://169.254.169.254/\`. Revalidate every redirect target with the same rules, and cap the number of hops. Do not forward credentials across hosts.

## Limits are part of the guard

A proxy without limits is a denial-of-service tool. Set:

- a short timeout (10–15 seconds)
- a maximum request body (256 KB is plenty for JSON)
- a maximum response size, with truncation reported honestly
- a per-IP rate limit

## Do not reflect everything

Strip hop-by-hop headers, never forward \`Cookie\` or \`Authorization\` unless the user explicitly supplied them for that host, and do not let the response set cookies on your origin. Return the body as data, not as a rendered document.

## Be honest about failures

Some targets block automated clients, require auth or use CORS in ways a proxy cannot fix. Report the real status and body instead of pretending the request succeeded.`,
  },
  {
    slug: "sandboxed-code-playground",
    title: "Sandboxing user JavaScript in an iframe",
    summary:
      "What sandbox=\"allow-scripts\" actually protects, where the console bridge fits, and the limits you must communicate.",
    category: "Security",
    level: "Intermediate",
    minutes: 6,
    date: "2026-10-29",
    tags: ["iframe", "sandbox", "postMessage", "playground"],
    body: `## Start with the sandbox attribute

An iframe with \`sandbox="allow-scripts"\` gets an opaque origin. It cannot read cookies, localStorage or the parent DOM for the embedding site, and it cannot navigate the top frame. That is the right baseline for a code playground.

Do **not** add \`allow-same-origin\` together with \`allow-scripts\` for untrusted code. That combination lets the frame remove its own sandbox and reach the parent.

## Build the document as a string

A playground usually assembles HTML, CSS and JS into one document and assigns it to \`srcDoc\`. Escape any closing \`</script>\` sequence inside the user's code so it cannot terminate the wrapper early:

\`\`\`js
const safe = js.replace(/<\\/script/gi, "<\\\\/script");
\`\`\`

## Console bridge

You cannot read the iframe console directly. Override the methods inside the frame and post messages to the parent:

\`\`\`js
["log", "warn", "error", "info"].forEach((type) => {
  const original = console[type];
  console[type] = (...args) => {
    parent.postMessage({ source: "playground", type, args: args.map(String) }, "*");
    original.apply(console, args);
  };
});
\`\`\`

On the parent, check \`event.data.source\` before rendering. Treat everything as text, never as HTML.

## Capture errors

\`window.onerror\` and \`unhandledrejection\` inside the frame turn silent failures into useful messages. Include the line number when the browser provides it.

## What it still cannot stop

The code runs on the visitor's machine with their CPU. An infinite loop can freeze the tab; a memory bomb can crash it. A production playground should add a timeout, a Web Worker for pure JS, or a server-side container for untrusted multi-user code. Say this clearly in the UI rather than implying perfect isolation.

## Reset deliberately

Re-key the iframe on every run so old timers and listeners die with the document. A stale interval writing to a detached canvas is a common source of confusing behaviour.`,
  },
  {
    slug: "streaming-ai-backend",
    title: "Streaming AI responses through your own backend",
    summary:
      "Keep provider keys server-side, stream tokens to the browser, and fail honestly when no key is configured.",
    category: "AI",
    level: "Intermediate",
    minutes: 8,
    date: "2026-10-14",
    tags: ["streaming", "Gemini", "Next.js", "security"],
    body: `## Never ship the key

A browser calling a provider directly exposes the key to anyone with DevTools. The backend should hold \`GEMINI_API_KEY\` and expose a narrow endpoint that accepts a mode and messages.

## Ask the provider for a stream

Set \`alt=sse\` on Gemini's \`streamGenerateContent\` endpoint. The response is server-sent events: lines beginning with \`data:\`, each containing a JSON chunk. Only the text parts belong in the answer; thinking parts and thought signatures must not be forwarded.

\`\`\`js
const response = await fetch(
  \`\${base}/v1beta/models/\${model}:streamGenerateContent?alt=sse\`,
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": process.env.GEMINI_API_KEY,
    },
    body: JSON.stringify({ systemInstruction, contents }),
  }
);
\`\`\`

## Re-stream plain text

Parsing SSE on the client is possible, but a simpler contract is to enqueue only the text deltas and return \`text/plain\`. The client reads chunks with \`response.body.getReader()\` and appends them to the last message.

## Gate on configuration

A status endpoint should report \`configured: boolean\`, the model name and a short note. The UI disables Send when the provider is missing and explains exactly which environment variable to set. Fake responses are worse than an honest empty state.

## Bound the work

- cap message count and characters
- cap output tokens and the thinking budget
- set a provider timeout
- rate limit per IP in memory for a single instance
- use a shared store (Redis, database) if you run multiple instances

In-memory limits are a speed bump, not a distributed quota. Say so in the docs.

## Handle the unhappy paths

401 and 403 mean the key is wrong. 429 means the provider is throttling. A timeout means the network or provider is slow. Map each to a specific message; do not collapse everything into "AI error".

## Privacy

Prompts and images leave the browser only when the user presses Send. History stays in localStorage unless you add accounts. Both facts belong in the interface.`,
  },
  {
    slug: "fast-local-tool-ui",
    title: "Designing a fast local tool interface",
    summary:
      "Patterns that keep twenty browser utilities feeling instant: local state, debounced heavy work, honest loading and keyboard flow.",
    category: "Performance",
    level: "Beginner",
    minutes: 5,
    date: "2026-09-30",
    tags: ["React", "performance", "UX", "localStorage"],
    body: `## Instant is a design decision

A tool that formats JSON in 8 ms should not show a spinner. Reserve loading states for work that actually takes time: decoding a large image, hashing a long string, parsing a huge XML file.

## Keep input and derived output separate

Store the raw input in state. Derive formatted output with \`useMemo\` or an explicit action. Avoid writing formatted text back into the input on every keystroke; it fights the cursor and makes undo useless.

## Debounce only the expensive part

For a live preview, debounce at 150–300 ms. For a button-driven transform, do nothing until the button is pressed. Mixing the two produces interfaces that feel unpredictable.

## Persist the small stuff

Favourites, recent tools and usage counts are perfect for localStorage. Wrap every read and write in try/catch: storage can be disabled, full or corrupt. Never let a failed write break the tool.

## Make the keyboard path obvious

Search should focus on \`/\`, the palette on \`⌘K\`, and Escape should close overlays. Do not hijack Tab. Show the shortcut in the UI so it is discoverable.

## Honest empty states

"No matches" is better than a blank panel. "Add GEMINI_API_KEY to enable this" is better than a disabled button with no explanation. A local tool should tell the user what it can and cannot do.

## Accessibility is not extra

Label every input, keep focus visible, use real buttons, and announce async results with \`aria-live\`. Colour contrast matters more in a utility than in a landing page because people read small monospace text for minutes.`,
  },
  {
    slug: "canvas-binary-art",
    title: "Turning a photo into binary art on a canvas",
    summary:
      "Luminance, adaptive contrast, glyph grids and export formats behind the Binary Art Studio.",
    category: "Design",
    level: "Intermediate",
    minutes: 7,
    date: "2026-09-12",
    tags: ["canvas", "ASCII", "binary", "generative"],
    body: `## Downsample first

The art is made of characters. Decide the number of columns, then compute rows from the image aspect ratio and the glyph cell shape. A monospace glyph is taller than it is wide, so the row count needs a correction factor or portraits stretch.

\`\`\`js
const cellW = outputWidth / cols;
const font = cellW / 0.62;
const cellH = font * 1.04;
const rows = Math.round(cols * (height / width) * (cellW / cellH));
\`\`\`

Draw the source image into a tiny offscreen canvas at \`cols × rows\`. Reading those pixels gives one luminance value per glyph.

## Luminance, not average RGB

\`0.299 R + 0.587 G + 0.114 B\` matches perceived brightness closely enough. Normalise to 0–1.

## Adaptive contrast

A dark photo and a bright photo should both produce readable art. Build a 256-bin histogram, find the 2nd and 98th percentiles, and stretch that range to 0–1. If the range is tiny, fall back to the full range to avoid amplifying noise.

## Choose the mapping

For binary, compare the adjusted luminance to a threshold and print \`0\` or \`1\`. Inverting usually looks better on a dark background because bright areas become dense digits.

For ASCII, use a ramp from light to dark: \`" .:-=+*#%@"\`. Index it with the adjusted value.

## Draw once, animate optionally

Drawing thousands of \`fillText\` calls is fast enough on a desktop canvas. For a reveal animation, draw a few rows per frame and stop on reduced-motion preference.

## Export deliberately

- PNG: call \`canvas.toBlob\`, best for sharing.
- SVG: emit one \`<text>\` per row with \`xml:space="preserve"\`, best for scaling.
- TXT: join the glyph grid, best for copy-paste and terminal art.

Keep the same grid used for the preview so exports match what the user saw.`,
  },
];

export const CATEGORIES = ["All", "Browser", "Security", "AI", "Performance", "Design"] as const;

export function getArticle(slug: string) {
  return ARTICLES.find((article) => article.slug === slug);
}
