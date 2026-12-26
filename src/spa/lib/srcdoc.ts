export const extractHtmlBody = (
  part: messenger.messages.MessagePart,
): string | null => {
  if (part.contentType === "text/html") return part.body ?? null;
  for (const p of part.parts ?? []) {
    const f = extractHtmlBody(p);
    if (f) return f;
  }
  return null;
}

const CID_RE = /cid:([^"'\s>)]+)/gi;

export const scanCidRefs = (
  part: messenger.messages.MessagePart,
): Set<string> => {
  const refs = new Set<string>();
  const visit = (p: messenger.messages.MessagePart): void => {
    if (p.contentType === "text/html" && p.body) {
      let m: RegExpExecArray | null;
      CID_RE.lastIndex = 0;
      while ((m = CID_RE.exec(p.body)) !== null) {
        let token = m[1] ?? "";
        if (token.startsWith("<")) token = token.slice(1);
        if (token.endsWith(">")) token = token.slice(0, -1);
        if (token) refs.add(token.toLowerCase());
      }
    }
    for (const child of p.parts ?? []) visit(child);
  };
  visit(part);
  return refs;
}

export const extractTextBody = (
  part: messenger.messages.MessagePart,
  collapseQuotes = true,
): string | null => {
  if (part.contentType === "text/plain") {
    return renderTextWithQuoteToggle(part.body ?? "", collapseQuotes);
  }
  for (const p of part.parts ?? []) {
    const f = extractTextBody(p, collapseQuotes);
    if (f) return f;
  }
  return null;
}

export const extractPreviewText = (
  part: messenger.messages.MessagePart,
): string => {
  const textPart = findPart(part, "text/plain");
  const htmlPart = textPart ? null : findPart(part, "text/html");
  const raw = textPart?.body ?? htmlToText(htmlPart?.body ?? "");
  return raw.replace(/\s+/g, " ").trim();
}

const findPart = (
  part: messenger.messages.MessagePart,
  contentType: string,
): messenger.messages.MessagePart | null => {
  if (part.contentType === contentType) return part;
  for (const p of part.parts ?? []) {
    const found = findPart(p, contentType);
    if (found) return found;
  }
  return null;
}

const htmlToText = (html: string): string => {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, noscript").forEach((el) => el.remove());
  return doc.body.textContent ?? "";
}

const QUOTE_HEADER_RE =
  /^(On\s[\s\S]{1,240}?\swrote:|Le\s[\s\S]{1,240}?\sa\s+écrit\s*:|Am\s[\s\S]{1,240}?\sschrieb\s|-{2,}\s*Original Message\s*-{2,}|From:\s)/i;

const FORWARDED_HEADER_RE =
  /^(?:-{2,}\s*Forwarded\s+message\s*-{2,}|Begin\s+forwarded\s+message\s*:|Forwarded\s+message\s*:)/i;

const escapeHtml = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeAttr = (s: string): string =>
  escapeHtml(s).replace(/"/g, "&quot;");

const URL_RE = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_URL_PUNCT_RE = /[.,!?;:]+$/;

const splitTrailingUrlPunctuation = (url: string): [string, string] => {
  let link = url;
  let trailing = "";

  const punct = link.match(TRAILING_URL_PUNCT_RE)?.[0] ?? "";
  if (punct) {
    link = link.slice(0, -punct.length);
    trailing = punct + trailing;
  }

  while (/[)\]}]$/.test(link)) {
    const close = link.at(-1)!;
    const open = close === ")" ? "(" : close === "]" ? "[" : "{";
    if (link.split(open).length >= link.split(close).length) break;
    link = link.slice(0, -1);
    trailing = close + trailing;
  }

  return [link, trailing];
};

const renderTextLinks = (raw: string): string => {
  let html = "";
  let lastIndex = 0;

  raw.replace(URL_RE, (match, offset: number) => {
    const [url, trailing] = splitTrailingUrlPunctuation(match);
    if (!url) return match;
    html += escapeHtml(raw.slice(lastIndex, offset));
    html += `<a href="${escapeAttr(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(url)}</a>`;
    html += escapeHtml(trailing);
    lastIndex = offset + match.length;
    return match;
  });

  return html + escapeHtml(raw.slice(lastIndex));
};

const isWhitespaceText = (n: Node): boolean =>
  n.nodeType === Node.TEXT_NODE && !(n.textContent ?? "").trim();

const isEmptyElement = (n: Node): boolean => {
  if (!(n instanceof Element)) return false;
  if (n.tagName === "BR") return true;
  return !n.textContent?.trim() && !n.querySelector("img");
};

const isInsignificant = (n: Node): boolean =>
  isWhitespaceText(n) || isEmptyElement(n);

const isQuoteContainer = (el: Element): boolean => {
  if (el.tagName === "BLOCKQUOTE") return true;
  const cls = typeof el.className === "string" ? el.className : "";
  if (
    /\b(gmail_quote|gmail_extra|gmail_quote_container|yahoo_quoted|moz-cite-prefix)\b/.test(
      cls,
    )
  ) {
    return true;
  }
  if (el.id === "appendonsend" || el.id === "divRplyFwdMsg") return true;
  return false;
};

const findContentRoot = (body: Element): Element => {
  let root = body;
  while (
    root.children.length === 1 &&
    root.firstElementChild!.tagName === "DIV" &&
    !isQuoteContainer(root.firstElementChild!)
  ) {
    root = root.firstElementChild!;
  }
  return root;
};

const markQuotedHtml = (doc: Document): void => {
  const body = doc.body;
  if (!body) return;
  const root = findContentRoot(body);
  const children = Array.from(root.childNodes);

  let lastIdx = children.length - 1;
  while (lastIdx >= 0 && isInsignificant(children[lastIdx]!)) lastIdx--;
  if (lastIdx < 0) return;

  const last = children[lastIdx]!;
  if (!(last instanceof Element) || !isQuoteContainer(last)) return;
  if (FORWARDED_HEADER_RE.test((last.textContent ?? "").trim())) return;

  let trimStart = lastIdx;
  for (let i = lastIdx - 1; i >= 0; i--) {
    const node = children[i]!;
    if (isInsignificant(node)) continue;
    const text = (node.textContent ?? "").trim();
    if (text && FORWARDED_HEADER_RE.test(text)) return;
    if (node instanceof Element) {
      if (text && text.length < 300 && QUOTE_HEADER_RE.test(text)) {
        trimStart = i;
      }
    }
    break;
  }

  // The blank lines between the reply and the quote (Thunderbird leaves a
  // <br> and an empty <p> there) fold away with it; left visible they read
  // as a tall gap above the "···".
  while (trimStart > 0 && isInsignificant(children[trimStart - 1]!)) trimStart--;
  if (trimStart === 0) return;
  const above = children[trimStart - 1];
  if (above instanceof Element && TRAILING_DESCEND_TAGS.has(above.tagName)) {
    trimTrailingBlankLines(above);
  }

  const toHide: Element[] = [];
  for (let i = trimStart; i < children.length; i++) {
    const node = children[i]!;
    if (node instanceof Element) {
      node.classList.add("nb-quoted");
      toHide.push(node);
    }
  }
  const first = toHide[0];
  if (!first) return;
  const parent = first.parentElement;
  if (!parent) return;

  const id = `nb-q-${Math.random().toString(36).slice(2, 8)}`;
  const checkbox = doc.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "nb-toggle-checkbox";
  checkbox.id = id;
  const label = doc.createElement("label");
  label.className = "nb-toggle-label";
  label.htmlFor = id;
  label.title = "Show trimmed content";
  label.appendChild(doc.createTextNode("···"));

  parent.insertBefore(checkbox, first);
  parent.insertBefore(label, first);
};

const renderTextWithQuoteToggle = (raw: string, collapseQuotes = true): string => {
  const preStyle = "white-space:pre-wrap;font-family:inherit;margin:0";
  const wrap = (s: string, cls = "") =>
    `<pre${cls ? ` class="${cls}"` : ""} style="${preStyle}">${renderTextLinks(s)}</pre>`;

  if (!collapseQuotes) return wrap(raw);

  const lines = raw.split("\n");
  const isQuoted = (line: string) => /^\s*>/.test(line);

  let i = lines.length - 1;
  while (i >= 0 && (lines[i] ?? "").trim() === "") i--;
  const contentEnd = i;

  while (i >= 0) {
    const line = lines[i] ?? "";
    if (!isQuoted(line) && line.trim() !== "") break;
    i--;
  }
  let trimStart = i + 1;

  const quotedLines = lines.slice(trimStart, contentEnd + 1).filter(isQuoted);
  if (quotedLines.length < 2) return wrap(raw);

  const firstQuotedText = (quotedLines[0] ?? "").replace(/^\s*>+\s?/, "").trim();
  if (FORWARDED_HEADER_RE.test(firstQuotedText)) return wrap(raw);

  while (i >= 0 && (lines[i] ?? "").trim() === "") i--;
  if (i >= 0) {
    const candidate = (lines[i] ?? "").trim();
    if (FORWARDED_HEADER_RE.test(candidate)) return wrap(raw);
    if (candidate.length < 300 && QUOTE_HEADER_RE.test(candidate)) {
      trimStart = i;
    }
  }

  const before = lines.slice(0, trimStart).join("\n").replace(/\s+$/, "");
  if (!before.trim()) return wrap(raw);
  const after = lines.slice(trimStart).join("\n");

  const id = `nb-q-${Math.random().toString(36).slice(2, 8)}`;
  return (
    wrap(before) +
    `<input type="checkbox" class="nb-toggle-checkbox" id="${id}">` +
    `<label class="nb-toggle-label" for="${id}" title="Show trimmed content">···</label>` +
    wrap(after, "nb-quoted")
  );
};

// The frame is auto-sized to its content (useIframeAutoHeight), so a vertical
// scrollbar inside it is only ever a sub-pixel measuring artifact.
const BASE_STYLES = `
  html{overflow-y:hidden!important}
  body{font-family:Roboto,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
       font-size:14px;margin:0!important;padding:8px 0!important;
       box-sizing:border-box;color:#111;word-break:break-word}
  img{max-width:100%;height:auto}a{color:#1a73e8}
  blockquote{border-left:3px solid #ddd;margin:0 0 0 8px;padding-left:8px;color:#555}
  table{border-collapse:collapse}
  .nb-toggle-checkbox{position:absolute;opacity:0;pointer-events:none}
  .nb-toggle-label{display:inline-block;padding:0 8px;margin:6px 0;
    background:#f1f3f4;border-radius:4px;cursor:pointer;color:#5f6368;
    font-size:14px;line-height:22px;letter-spacing:1px;user-select:none}
  .nb-toggle-label:hover{background:#e8eaed}
  .nb-toggle-checkbox:not(:checked) ~ .nb-quoted{display:none}
  .nb-toggle-checkbox:checked ~ .nb-toggle-label{display:none}
  .nb-blocked-image{display:none!important}
`;

const DARK_PROSE_OVERRIDES = `
  html{color-scheme:dark;background:transparent}
  body{background:transparent;color:#f5f5f5}
  a{color:#8ab4f8}
  blockquote{border-left-color:rgba(255,255,255,0.22);color:rgba(255,255,255,0.7)}
  .nb-toggle-label{background:#525252;color:rgba(255,255,255,0.84)}
  .nb-toggle-label:hover{background:#616161}
`;

const DARK_PAPER_OVERRIDES = `
  html{color-scheme:light;background:#ffffff;border-radius:4px}
  body{background:#ffffff;color:#111;padding:12px 16px!important}
`;

const baseStylesFor = (dark: boolean, styledHtml: boolean): string => {
  if (!dark) return BASE_STYLES;
  return BASE_STYLES + (styledHtml ? DARK_PAPER_OVERRIDES : DARK_PROSE_OVERRIDES);
};

const hasExplicitHtmlStyling = (doc: Document): boolean => {
  if (Array.from(doc.querySelectorAll("style")).some((el) => (el.textContent ?? "").trim().length > 0)) {
    return true;
  }
  if (doc.querySelector("[bgcolor], [background], font[color]")) {
    return true;
  }
  return Array.from(doc.querySelectorAll<HTMLElement>("[style]")).some((el) => {
    const raw = el.getAttribute("style") ?? "";
    return /(?:^|;)\s*(?:background(?:-color|-image)?|color)\s*:/i.test(raw);
  });
};

// The rendered body is a srcdoc iframe with `sandbox="allow-same-origin"` (needed
// so useIframeAutoHeight can measure contentDocument). Scripts are already off via
// sandbox; this CSP is what actually stops a message from phoning home through the
// dozen non-<img> channels — remote stylesheets, webfonts, nested frames, <object>,
// <video poster>, form posts. Never add `allow-scripts` to that iframe: same-origin
// + scripts would give message HTML reach into the extension's messenger.* APIs.
const csp = (showImages: boolean): string => {
  const remote = showImages ? " https: http:" : "";
  return [
    "default-src 'none'",
    `img-src data: cid: blob:${remote}`,
    `media-src data: cid: blob:${remote}`,
    "style-src 'unsafe-inline'",
    "font-src data:",
    "script-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
};

const cspMeta = (showImages: boolean): string =>
  `<meta http-equiv="Content-Security-Policy" content="${escapeAttr(csp(showImages))}">`;

// Belt-and-braces for the same channels, in case a Thunderbird build ignores a
// meta-tag CSP inside srcdoc. Also drops redirects, which no mail body needs.
const stripActiveContent = (doc: Document): void => {
  doc
    .querySelectorAll("script, noscript, iframe, frame, object, embed, base, link, meta[http-equiv]")
    .forEach((el) => {
      // Keep the CSP we are about to insert and harmless charset declarations.
      if (el.tagName === "META" && !/refresh/i.test(el.getAttribute("http-equiv") ?? "")) return;
      el.remove();
    });
};

const isRemoteUrl = (value: string | null): boolean => {
  const url = value?.trim();
  if (!url) return false;
  const lower = url.toLowerCase();
  return !lower.startsWith("data:") && !lower.startsWith("cid:");
};

const hasRemoteBackground = (backgroundImage: string): boolean => {
  if (!backgroundImage || backgroundImage === "none") return false;
  return /url\(\s*(?!['"]?(?:data|cid):)/i.test(backgroundImage);
};

const blockRemoteImages = (doc: Document): void => {
  doc.querySelectorAll("img").forEach((img) => {
    const src = img.getAttribute("src");
    const srcset = img.getAttribute("srcset");
    if (isRemoteUrl(src) || isRemoteUrl(srcset)) {
      img.dataset.src = src ?? "";
      img.dataset.srcset = srcset ?? "";
      img.removeAttribute("src");
      img.removeAttribute("srcset");
      img.classList.add("nb-blocked-image");
    }
  });

  doc.querySelectorAll("source").forEach((source) => {
    const srcset = source.getAttribute("srcset");
    if (isRemoteUrl(srcset)) {
      source.dataset.srcset = srcset ?? "";
      source.removeAttribute("srcset");
    }
  });

  doc.querySelectorAll("video[poster]").forEach((video) => {
    const poster = video.getAttribute("poster");
    if (isRemoteUrl(poster)) video.removeAttribute("poster");
  });

  doc.querySelectorAll('input[type="image"]').forEach((input) => {
    if (isRemoteUrl(input.getAttribute("src"))) input.removeAttribute("src");
  });

  doc.querySelectorAll<HTMLElement>("[style]").forEach((el) => {
    const backgroundImage = el.style.backgroundImage;
    if (hasRemoteBackground(backgroundImage)) {
      el.dataset.bgimg = backgroundImage;
      el.style.backgroundImage = "none";
    }
  });
};

export const hasBlockedRemoteImages = (rawHtml: string): boolean => {
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  if (
    Array.from(doc.querySelectorAll("img")).some(
      (img) => isRemoteUrl(img.getAttribute("src")) || isRemoteUrl(img.getAttribute("srcset")),
    )
  ) {
    return true;
  }
  if (
    Array.from(doc.querySelectorAll("source")).some((source) =>
      isRemoteUrl(source.getAttribute("srcset")),
    )
  ) {
    return true;
  }
  if (
    Array.from(doc.querySelectorAll("video[poster]")).some((video) =>
      isRemoteUrl(video.getAttribute("poster")),
    )
  ) {
    return true;
  }
  if (
    Array.from(doc.querySelectorAll('input[type="image"]')).some((input) =>
      isRemoteUrl(input.getAttribute("src")),
    )
  ) {
    return true;
  }
  return Array.from(doc.querySelectorAll<HTMLElement>("[style]")).some((el) =>
    hasRemoteBackground(el.style.backgroundImage),
  );
};

/** Wrappers that are pure layout; a blank one at the end is just a blank line. */
const BLANK_WRAPPER_TAGS = new Set(["DIV", "P", "SPAN", "FONT", "CENTER"]);
/** Containers whose last child is still the end of the message. */
const TRAILING_DESCEND_TAGS = new Set(["DIV", "P", "SPAN", "FONT", "CENTER", "BODY"]);

const isBlankTrailingNode = (n: Node): boolean => {
  if (n.nodeType === Node.COMMENT_NODE) return true;
  if (isWhitespaceText(n)) return true;
  if (!(n instanceof Element)) return false;
  if (n.tagName === "BR") return true;
  return (
    BLANK_WRAPPER_TAGS.has(n.tagName) &&
    !n.textContent?.trim() &&
    !n.querySelector("img, table, hr, video, svg, input, picture")
  );
};

/**
 * Mail clients pad the end of a message with empty lines (`<div><br></div>`,
 * a stray `<br>`), often nested inside the wrapper Gmail and Apple Mail put
 * around everything. Webmail hides them; rendered as-is they leave a tall
 * blank band under every message.
 */
const trimTrailingBlankLines = (root: Element | null): void => {
  let container: Element | null = root;
  while (container) {
    let last: ChildNode | null = container.lastChild;
    while (last && isBlankTrailingNode(last)) {
      last.remove();
      last = container.lastChild;
    }
    container =
      last instanceof Element && TRAILING_DESCEND_TAGS.has(last.tagName) ? last : null;
  }
};

export const buildSrcdoc = (
  rawHtml: string,
  showImages: boolean,
  dark = false,
  collapseQuotes = true,
): string => {
  const doc = new DOMParser().parseFromString(rawHtml, "text/html");
  stripActiveContent(doc);
  if (!showImages) blockRemoteImages(doc);
  trimTrailingBlankLines(doc.body);
  if (collapseQuotes) markQuotedHtml(doc);
  const styledHtml = dark && hasExplicitHtmlStyling(doc);
  // Built as elements, not markup: addons.thunderbird.net's linter rejects
  // insertAdjacentHTML with a template string, however constant.
  const meta = doc.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content = csp(showImages);
  const style = doc.createElement("style");
  style.textContent = baseStylesFor(dark, styledHtml);
  doc.head.prepend(meta, style);
  return `<!DOCTYPE html>${doc.documentElement.outerHTML}`;
}

/** What the user just wrote in the composer: its HTML, or its text in plain mode. */
export const buildComposedSrcdoc = (
  text: string,
  html?: string,
  dark = false,
  collapseQuotes = true,
): string =>
  html?.trim()
    ? buildSrcdoc(html, false, dark, collapseQuotes)
    : buildTextSrcdoc(text, dark, collapseQuotes);

export const buildTextSrcdoc = (
  rawText: string,
  dark = false,
  collapseQuotes = true,
): string =>
  `<!DOCTYPE html><html><head>${cspMeta(false)}<style>${baseStylesFor(dark, false)}</style></head>` +
  `<body>${renderTextWithQuoteToggle(rawText.replace(/\s+$/, ""), collapseQuotes)}</body></html>`;

export const extractRawTextBody = (
  part: messenger.messages.MessagePart,
): string | null => {
  if (part.contentType === "text/plain") return part.body ?? "";
  for (const p of part.parts ?? []) {
    const found = extractRawTextBody(p);
    if (found !== null) return found;
  }
  const html = extractHtmlBody(part);
  return html ? htmlToText(html) : null;
};
