function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeUrl(url: string) {
  const trimmed = url.trim();
  if (!trimmed) return "#";
  // Protocol-relative URLs (//host) are rejected: they inherit the page
  // scheme and bypass an explicit http(s) check.
  if (trimmed.startsWith("//")) return "#";
  if (/^(https?:\/\/|mailto:|#|\/(?!\/))/i.test(trimmed)) return trimmed;
  return "#";
}

function inline(value: string) {
  let out = escapeHtml(value);

  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/(^|[^_])_([^_\n]+)_/g, "$1<em>$2</em>");
  out = out.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_match, label: string, url: string) =>
      `<a href="${escapeHtml(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${label}</a>`
  );
  return out;
}

/**
 * Small, dependency-free Markdown renderer.
 * Raw HTML is escaped first, so content can never inject markup.
 */
export function renderMarkdown(markdown: string): string {
  const source = markdown.replace(/\r\n/g, "\n");
  const blocks: string[] = [];
  const withPlaceholders = source.replace(/```([a-z0-9-]*)\n([\s\S]*?)```/gi, (_m, lang, code) => {
    const index = blocks.length;
    blocks.push(
      `<pre><code data-lang="${escapeHtml(String(lang || "text"))}">${escapeHtml(
        String(code).replace(/\n$/, "")
      )}</code></pre>`
    );
    return `\n\n@@CODEBLOCK_${index}@@\n\n`;
  });

  const lines = withPlaceholders.split("\n");
  const html: string[] = [];
  let paragraph: string[] = [];
  let list: "ul" | "ol" | null = null;
  let quote: string[] = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      html.push(`<p>${inline(paragraph.join(" "))}</p>`);
      paragraph = [];
    }
  };

  const closeList = () => {
    if (list) {
      html.push(`</${list}>`);
      list = null;
    }
  };

  const flushQuote = () => {
    if (quote.length) {
      html.push(`<blockquote>${inline(quote.join(" "))}</blockquote>`);
      quote = [];
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();

    if (!line.trim()) {
      flushParagraph();
      closeList();
      flushQuote();
      continue;
    }

    const placeholder = line.match(/^@@CODEBLOCK_(\d+)@@$/);
    if (placeholder) {
      flushParagraph();
      closeList();
      flushQuote();
      html.push(blocks[Number(placeholder[1])] || "");
      continue;
    }

    if (/^#{1,4}\s+/.test(line)) {
      flushParagraph();
      closeList();
      flushQuote();
      const level = line.match(/^#+/)?.[0].length || 1;
      html.push(`<h${level}>${inline(line.replace(/^#+\s+/, ""))}</h${level}>`);
      continue;
    }

    if (/^>\s?/.test(line)) {
      flushParagraph();
      closeList();
      quote.push(line.replace(/^>\s?/, ""));
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(line.trim())) {
      flushParagraph();
      closeList();
      flushQuote();
      html.push("<hr />");
      continue;
    }

    const unordered = line.match(/^\s*[-*+]\s+(.+)/);
    if (unordered) {
      flushParagraph();
      flushQuote();
      if (list !== "ul") {
        closeList();
        html.push("<ul>");
        list = "ul";
      }
      html.push(`<li>${inline(unordered[1])}</li>`);
      continue;
    }

    const ordered = line.match(/^\s*\d+[.)]\s+(.+)/);
    if (ordered) {
      flushParagraph();
      flushQuote();
      if (list !== "ol") {
        closeList();
        html.push("<ol>");
        list = "ol";
      }
      html.push(`<li>${inline(ordered[1])}</li>`);
      continue;
    }

    closeList();
    flushQuote();
    paragraph.push(line.trim());
  }

  flushParagraph();
  closeList();
  flushQuote();

  return html.join("\n");
}

export function plainText(markdown: string) {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`[\]()!-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function readingTime(markdown: string) {
  const words = plainText(markdown).split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 210));
}
