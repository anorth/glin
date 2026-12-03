import { describe, expect, it } from "vitest";
import {
  absolutizeHrefAndSrc,
  cleanHtml,
  collapseBlankLines,
  findLinkedMedia,
  injectOfflineCsp,
  isExecutableScript,
  OFFLINE_ARCHIVE_CSP,
  parseHtml,
  readCanonicalUrl,
  readTitle,
  reduceHtmlForExtraction,
  rewriteImageTags,
  rewriteStylesheetLinks,
  serializeHtml,
  stripExecutableScripts,
} from "./html.js";

const BASE_URL = "http://127.0.0.1:8080/blog/post/";

describe("reduceHtmlForExtraction", () => {
  it("non-content elements and head", () => {
    const reduced = reduceHtmlForExtraction(`<!doctype html><html><head>
      <title>A title</title><meta charset="utf-8"><meta name="author" content="Ada">
      <meta property="og:title" content="A title"><meta name="empty">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'">
      <link href="style.css"><style>body {color:red}</style></head><body>
      <!-- hidden comment --><script>alert(1)</script><script type="application/ld+json">{}</script>
      <noscript>Fallback</noscript><template><p>Template</p></template><svg><text>Icon</text></svg>
      <nav>Navigation</nav><header>Header</header><main><p>Article</p></main>
      <aside>Aside</aside><footer>Footer</footer><section>Comments</section></body></html>`);
    const root = parseHtml(reduced);
    expect(reduced).not.toMatch(/<!--|<script|<style|<link|<noscript|<template|<svg|http-equiv/i);
    expect(root.querySelector("head")?.querySelectorAll("title, meta").map((el) => el.toString())).toEqual([
      "<title>A title</title>", '<meta name="author" content="Ada">',
      '<meta property="og:title" content="A title">',
    ]);
    for (const tag of ["nav", "header", "main", "aside", "footer", "section"]) {
      expect(root.querySelector(tag)).not.toBeNull();
    }
  });

  it("content attributes and verbatim URLs", () => {
    const html = `<html lang="en" class="page"><body id="main" data-value="x">
      <img SRC='images/a&amp;b%20c.png?x=1&amp;y=2' alt="A &amp; B" title="Figure" srcset="other.png 2x" width="600">
      <a href='https://example.test/a?x=1&amp;y=2#part' onclick="bad()">Link</a>
      <meta name="author" property="article:author" content="Ada">
      <time datetime="2026-12-03">Today</time><ol start="3"><li>Third</li></ol>
      <table><tr><td colspan="2" rowspan="3">Cell</td></tr></table></body></html>`;
    const before = parseHtml(html);
    const reduced = reduceHtmlForExtraction(html);
    const after = parseHtml(reduced);
    expect(reduced).not.toMatch(/class=|id=|data-value=|srcset=|width=|onclick=/);
    for (const [selector, attributes] of [
      ["html", ["lang"]], ["img", ["src", "alt", "title"]], ["a", ["href"]],
      ["meta", ["name", "property", "content"]], ["time", ["datetime"]],
      ["ol", ["start"]], ["td", ["colspan", "rowspan"]],
    ] as const) {
      for (const attr of attributes) {
        expect(after.querySelector(selector)?.getAttribute(attr)).toBe(before.querySelector(selector)?.getAttribute(attr));
      }
    }
    expect(reduced).toContain('SRC="images/a&amp;b%20c.png?x=1&amp;y=2"');
    expect(reduced).toContain('href="https://example.test/a?x=1&amp;y=2#part"');
  });

  it("literal pre and textarea", () => {
    const pre = '\r\n  <code>one\t two\r\n\r\n   three &amp; four</code>\r\n  ';
    const textarea = '\r\n  <p>literal markup</p>\r\n\r\n\tend  ';
    const reduced = reduceHtmlForExtraction(`<body><pre class="code">${pre}</pre><textarea rows="4">${textarea}</textarea></body>`);
    expect(reduced.match(/<pre>([\s\S]*?)<\/pre>/)?.[1]).toBe(pre);
    expect(reduced.match(/<textarea>([\s\S]*?)<\/textarea>/)?.[1]).toBe(textarea);
  });

  it("body text and inline spacing", () => {
    const html = `<html><body><nav> Home <a href="/">Index</a> </nav>
      <h1>Title</h1> <p>Some <em>emphasis</em> <strong>and strength</strong>.</p>
      <script>Discard this</script><style>and this</style><noscript>fallback</noscript>
      <template>template</template><svg><text>icon</text></svg>
      <blockquote>Quoted text</blockquote> <ul><li>First</li> <li>Second</li></ul>
      <table><tr><td>Left</td> <td>Right</td></tr></table> <footer>Done</footer></body></html>`;
    const before = parseHtml(html);
    for (const el of before.querySelectorAll("script, style, noscript, template, svg")) el.remove();
    const normalize = (text: string) => text.replace(/\s+/g, " ").trim();
    expect(normalize(parseHtml(reduceHtmlForExtraction(html)).querySelector("body")!.text)).toBe(
      normalize(before.querySelector("body")!.text),
    );
  });

  it("minified block boundaries", () => {
    const html = "<html><body><div><h1>Title</h1><p>First <em>paragraph</em>.</p><ul><li>One</li><li>Two</li></ul><table><tr><td>Cell</td></tr></table></div></body></html>";
    const reduced = reduceHtmlForExtraction(html);
    expect(reduced.split("\n")).toEqual([
      "<html>", "<body>", "<div>", "<h1>Title</h1>", "<p>First <em>paragraph</em>.</p>",
      "<ul>", "<li>One</li>", "<li>Two</li></ul>", "<table>", "<tr>",
      "<td>Cell</td></tr></table></div></body></html>",
    ]);
    expect(Math.max(...reduced.split("\n").map((line) => line.length))).toBeLessThan(html.length);
  });
});

const FIXTURE_HTML = `<!DOCTYPE html>
<html><head>
<title>Test Article</title>
<link rel="canonical" href="/blog/post/">
</head><body>
<img src="/photo.png" alt="local">
<img src="data:image/png;base64,abc" alt="inline">
<img src="blob:ignored" alt="blob">
<a href="/paper.pdf">PDF</a>
<a href="/clip.mp3">Audio link</a>
<video src="/movie.mp4"></video>
<audio src="/pod.ogg"></audio>
</body></html>`;

describe("readTitle", () => {
  it("reads the document title", () => {
    const root = parseHtml(FIXTURE_HTML);
    expect(readTitle(root)).toBe("Test Article");
  });
});

describe("readCanonicalUrl", () => {
  it("resolves canonical link against base URL", () => {
    const root = parseHtml(FIXTURE_HTML);
    expect(readCanonicalUrl(root, BASE_URL)).toBe(
      "http://127.0.0.1:8080/blog/post/",
    );
  });
});

describe("rewriteImageTags", () => {
  it("rewrites localizable img src and adds data-original-src", async () => {
    const root = parseHtml(FIXTURE_HTML);
    const result = await rewriteImageTags({
      root,
      baseUrl: BASE_URL,
      localize: async () => "images/photo.png",
    });

    expect(result.localizedCount).toBe(1);
    const html = serializeHtml(root);
    expect(html).toContain('src="images/photo.png"');
    expect(html).toContain(
      'data-original-src="http://127.0.0.1:8080/photo.png"',
    );
    expect(html).toContain('src="data:image/png;base64,abc"');
    expect(html.match(/data-original-src/g)?.length).toBe(1);
  });

  it("drops srcset when src is localized so CSP does not load remote candidates", async () => {
    const root = parseHtml(
      '<img src="/photo.png" srcset="/photo-2x.png 2x" sizes="100vw">',
    );
    await rewriteImageTags({
      root,
      baseUrl: BASE_URL,
      localize: async () => "images/photo.png",
    });

    const img = root.querySelector("img");
    expect(img?.getAttribute("src")).toBe("images/photo.png");
    expect(img?.getAttribute("srcset")).toBeUndefined();
    expect(img?.getAttribute("data-original-srcset")).toBe("/photo-2x.png 2x");
    expect(img?.getAttribute("sizes")).toBeUndefined();
  });

  it("strips remote src when localize returns null", async () => {
    const root = parseHtml('<img src="/missing.png">');
    const result = await rewriteImageTags({
      root,
      baseUrl: "http://example.com/",
      localize: async () => null,
    });

    expect(result.localizedCount).toBe(0);
    const img = root.querySelector("img");
    expect(img?.getAttribute("src")).toBeUndefined();
    expect(img?.getAttribute("data-original-src")).toBe(
      "http://example.com/missing.png",
    );
  });

  it("localizes data-src instead of placeholder src", async () => {
    const root = parseHtml(
      '<img src="/placeholder.png" data-src="/real.png" alt="lazy">',
    );
    const result = await rewriteImageTags({
      root,
      baseUrl: BASE_URL,
      localize: async (url) =>
        url.endsWith("/real.png") ? "images/real.png" : null,
    });

    expect(result.localizedCount).toBe(1);
    const img = root.querySelector("img");
    expect(img?.getAttribute("src")).toBe("images/real.png");
    expect(img?.getAttribute("data-src")).toBeUndefined();
    expect(img?.getAttribute("data-original-src")).toBe(
      "http://127.0.0.1:8080/real.png",
    );
  });

  it("strips lazy-load attrs when data-src localization fails", async () => {
    const root = parseHtml(
      '<img src="/placeholder.png" data-src="/missing.png">',
    );
    const result = await rewriteImageTags({
      root,
      baseUrl: BASE_URL,
      localize: async () => null,
    });

    expect(result.localizedCount).toBe(0);
    const img = root.querySelector("img");
    expect(img?.getAttribute("src")).toBeUndefined();
    expect(img?.getAttribute("data-src")).toBeUndefined();
    expect(img?.getAttribute("data-original-src")).toBe(
      "http://127.0.0.1:8080/missing.png",
    );
  });
});

describe("rewriteStylesheetLinks", () => {
  it("rewrites stylesheet link href and adds data-original-href", async () => {
    const root = parseHtml(
      '<link rel="stylesheet" href="/site.css"><link rel="canonical" href="/x">',
    );
    const result = await rewriteStylesheetLinks({
      root,
      baseUrl: BASE_URL,
      localize: async () => "styles/site.css",
    });

    expect(result.localizedCount).toBe(1);
    const html = serializeHtml(root);
    expect(html).toContain('href="styles/site.css"');
    expect(html).toContain(
      `data-original-href="http://127.0.0.1:8080/site.css"`,
    );
    expect(html).toContain('rel="canonical"');
  });
});

describe("injectOfflineCsp", () => {
  it("inserts CSP meta as the first element in head", () => {
    const root = parseHtml("<html><head><title>x</title></head><body></body></html>");
    injectOfflineCsp(root);
    const html = serializeHtml(root);

    expect(html).toContain(
      `<meta http-equiv="Content-Security-Policy" content="${OFFLINE_ARCHIVE_CSP}">`,
    );
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<title>"));
  });

  it("creates head when missing", () => {
    const root = parseHtml("<html><body></body></html>");
    injectOfflineCsp(root);
    const html = serializeHtml(root);

    expect(html).toContain("Content-Security-Policy");
    expect(html).toContain("<head>");
  });
});

describe("findLinkedMedia", () => {
  it("reports linked PDFs, audio, and video without downloading", () => {
    const root = parseHtml(FIXTURE_HTML);
    const media = findLinkedMedia(root, BASE_URL);

    expect(media).toEqual(
      expect.arrayContaining([
        { url: "http://127.0.0.1:8080/paper.pdf", type: "pdf" },
        { url: "http://127.0.0.1:8080/clip.mp3", type: "audio" },
        { url: "http://127.0.0.1:8080/pod.ogg", type: "audio" },
        { url: "http://127.0.0.1:8080/movie.mp4", type: "video" },
      ]),
    );
    expect(media).toHaveLength(4);
  });
});

describe("isExecutableScript", () => {
  it("treats src, missing type, and JS types as executable", () => {
    expect(isExecutableScript(parseHtml('<script src="/app.js">').querySelector("script")!)).toBe(
      true,
    );
    expect(isExecutableScript(parseHtml("<script>alert(1)</script>").querySelector("script")!)).toBe(
      true,
    );
    expect(isExecutableScript(parseHtml('<script type="">x</script>').querySelector("script")!)).toBe(
      true,
    );
    expect(
      isExecutableScript(
        parseHtml('<script type="text/javascript">x</script>').querySelector("script")!,
      ),
    ).toBe(true);
    expect(
      isExecutableScript(
        parseHtml('<script type="module">import x</script>').querySelector("script")!,
      ),
    ).toBe(true);
  });

  it("treats non-JS script types as data", () => {
    expect(
      isExecutableScript(
        parseHtml('<script type="application/json">{}</script>').querySelector("script")!,
      ),
    ).toBe(false);
    expect(
      isExecutableScript(
        parseHtml('<script type="application/ld+json">{}</script>').querySelector("script")!,
      ),
    ).toBe(false);
    expect(
      isExecutableScript(
        parseHtml('<script type="text/template"><p></script>').querySelector("script")!,
      ),
    ).toBe(false);
  });

  it("treats a non-JS type as data even when src is set, since the browser never fetches it", () => {
    expect(
      isExecutableScript(
        parseHtml('<script type="application/json" src="data.json"></script>').querySelector(
          "script",
        )!,
      ),
    ).toBe(false);
  });
});

describe("stripExecutableScripts", () => {
  it("removes executable scripts but keeps data scripts", () => {
    const root = parseHtml(`<html><body>
<script>plugin()</script>
<script type="application/json" id="__NEXT_DATA__">{"title":"Article"}</script>
<script src="/bundle.js"></script>
</body></html>`);
    expect(stripExecutableScripts(root)).toBe(2);
    const out = serializeHtml(root);
    expect(out).not.toContain("plugin()");
    expect(out).not.toContain("bundle.js");
    expect(out).toContain('type="application/json"');
    expect(out).toContain("__NEXT_DATA__");
  });
});

describe("cleanHtml", () => {
  const BASE = "http://example.test/index/";

  it("removes executable script and style by default and absolutizes href/src", () => {
    const html = `<!DOCTYPE html><html><head>
<title>Index</title>
<style>body { color: red; }</style>
<script>alert(1)</script>
<script type="application/json">{"x":1}</script>
<link rel="stylesheet" href="/site.css">
</head><body>
<a href="/page">Link</a>
<img src="/photo.png">
</body></html>`;

    const { root, title, scriptsStripped, stylesStripped } = cleanHtml(html, {
      omitScripts: true,
      omitStyles: true,
      baseUrl: BASE,
    });
    const out = serializeHtml(root);

    expect(title).toBe("Index");
    expect(scriptsStripped).toBe(1);
    expect(stylesStripped).toBe(1);
    expect(out).not.toContain("alert(1)");
    expect(out).toContain('type="application/json"');
    expect(out).not.toContain("<style");
    expect(out).toContain('href="http://example.test/site.css"');
    expect(out).toContain('href="http://example.test/page"');
    expect(out).toContain('src="http://example.test/photo.png"');
  });

  it("preserves script and style when omit flags are false", () => {
    const html =
      "<html><head><style>x{}</style><script>y</script></head><body></body></html>";
    const { root } = cleanHtml(html, {
      omitScripts: false,
      omitStyles: false,
      baseUrl: BASE,
    });
    const out = serializeHtml(root);

    expect(out).toContain("<style");
    expect(out).toContain("<script");
  });
});

describe("absolutizeHrefAndSrc", () => {
  it("leaves data and mailto URLs unchanged", () => {
    const root = parseHtml(
      '<a href="mailto:a@b.c">x</a><img src="data:image/png;base64,abc">',
    );
    absolutizeHrefAndSrc(root, "http://example.test/");
    const html = serializeHtml(root);
    expect(html).toContain('href="mailto:a@b.c"');
    expect(html).toContain('src="data:image/png;base64,abc"');
  });
});

describe("collapseBlankLines", () => {
  it("collapses two or more consecutive newlines to one", () => {
    expect(collapseBlankLines("a\n\n\n\nb")).toBe("a\nb");
    expect(collapseBlankLines("a\n\nb")).toBe("a\nb");
  });

  it("strips trailing spaces on blank lines before collapse", () => {
    expect(collapseBlankLines("a\n   \n   \n   \nb")).toBe("a\nb");
  });

  it("strips mixed trailing tabs and spaces on blank lines", () => {
    expect(collapseBlankLines("a\n \t \n\t \n \t \nb")).toBe("a\nb");
  });

  it("strips trailing whitespace before collapse, not after", () => {
    expect(collapseBlankLines("a\n   \n\n\nb")).toBe("a\nb");
  });

  it("normalizes CRLF and clears whitespace-only lines before collapse", () => {
    expect(collapseBlankLines("a\r\n   \r\n   \r\n   \r\nb")).toBe("a\nb");
    expect(collapseBlankLines("a\r\n\r\n\r\nb")).toBe("a\nb");
  });

  it("clears nbsp-only lines before collapse", () => {
    expect(collapseBlankLines("a\n\u00a0\u00a0\n\u00a0\n\u00a0\nb")).toBe("a\nb");
  });
});
