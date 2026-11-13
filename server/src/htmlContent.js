// Converts the CMS HTML used on vidyavision.com (college profile sections,
// exam overviews and articles) into the markdown the chat widget renders:
// headings -> **bold** lines, paragraphs, "- " bullet lists, numbered lists,
// [label](url) links and pipe tables. Styling, images and scripts are dropped.

const ENTITIES = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ndash: "–", mdash: "—",
  rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", bull: "•", rarr: "→",
  larr: "←", times: "×", deg: "°", copy: "©", reg: "®", trade: "™", middot: "·", rupee: "₹",
};

function decodeEntities(text) {
  return String(text || "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, code) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 ? String.fromCodePoint(n) : " ";
    }
    return ENTITIES[code.toLowerCase()] ?? " ";
  });
}

// Inline HTML -> one line of text (links kept as [label](url)).
function inlineText(html) {
  return decodeEntities(
    String(html || "")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (m, href, label) => {
        const text = label.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        return text ? `[${text}](${href})` : "";
      })
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/[ \t ]+/g, " ")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

function tableToMarkdown(tableHtml) {
  const rows = [...tableHtml.matchAll(/<tr\b[\s\S]*?<\/tr>/gi)]
    .map((tr) => [...tr[0].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => inlineText(c[1]).replace(/\|/g, "\\|")))
    .filter((cells) => cells.some(Boolean));
  if (!rows.length) return "";
  const width = Math.max(...rows.map((r) => r.length));
  if (width === 1) return rows.map((r) => r[0]).join("\n\n"); // layout table, not data
  const pad = (r) => [...r, ...Array(width - r.length).fill("")];
  const [head, ...body] = rows.map(pad);
  return [
    `| ${head.map((c) => c || " ").join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...body.map((r) => `| ${r.map((c) => c || " ").join(" | ")} |`),
  ].join("\n");
}

function listToMarkdown(listHtml, ordered) {
  let n = 0;
  return [...listHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
    .map((m) => inlineText(m[1].replace(/<\/?(ul|ol)\b[^>]*>/gi, " ")))
    .filter(Boolean)
    .map((text) => (ordered ? `${++n}. ${text}` : `- ${text}`))
    .join("\n");
}

// Block HTML -> markdown, with blocks separated by blank lines.
function htmlToMarkdown(html) {
  let s = String(html || "")
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<img\b[^>]*>/gi, " ");
  const blocks = [];
  const keep = (text) => `\u0000${blocks.push(text) - 1}\u0000`;
  // Tables and lists first (they contain <p>/<strong> of their own).
  s = s.replace(/<table\b[\s\S]*?<\/table>/gi, (t) => keep(tableToMarkdown(t)));
  s = s.replace(/<(ul|ol)\b[^>]*>[\s\S]*?<\/\1>/gi, (l, tag) => keep(listToMarkdown(l, tag.toLowerCase() === "ol")));
  s = s.replace(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi, (h, inner) => {
    const text = inlineText(inner);
    return text ? keep(`**${text.replace(/\*\*/g, "")}**`) : " ";
  });
  s = s.replace(/<\/?(p|div|section|article|blockquote|tbody|thead)\b[^>]*>|<br\s*\/?>/gi, "\n\n");
  const out = s
    .split(/\n{2,}/)
    .flatMap((chunk) => chunk.split(/(\u0000\d+\u0000)/))
    .map((part) => {
      const m = part.match(/^\u0000(\d+)\u0000$/);
      return m ? blocks[Number(m[1])] : inlineText(part);
    })
    .map((p) => p.trim())
    .filter(Boolean);
  // Drop exact repeats of the previous block (CMS often duplicates headings).
  return out.filter((p, i) => p !== out[i - 1]).join("\n\n");
}

// Plain one-paragraph text (no markdown), for search and summaries.
function htmlToText(html) {
  return htmlToMarkdown(html)
    .replace(/^\|.*\|$/gm, (row) => row.replace(/\s*\|\s*/g, " ").trim())
    .replace(/^\|?\s*-{3}.*$/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

module.exports = { htmlToMarkdown, htmlToText, decodeEntities, inlineText };
