import { fromHtml } from "hast-util-from-html";
import { defaultHandlers, toMdast, type Handle } from "hast-util-to-mdast";
import { gfmToMarkdown } from "mdast-util-gfm";
import { toMarkdown } from "mdast-util-to-markdown";
import type { Element, Nodes } from "hast";
import type { Root, RootContent } from "mdast";

function text(node: Nodes): string {
  return node.type === "text" ? node.value : "children" in node ? node.children.map(text).join("") : "";
}

function find(node: Nodes, tag: string): Element | undefined {
  if (!("children" in node)) return;
  for (const child of node.children) {
    if (child.type === "element" && child.tagName === tag) return child;
    const found = find(child, tag);
    if (found) return found;
  }
}

export type HtmlBlocks = {
  title: string | null;
  blocks: string[];
  blockNodes: RootContent[][];
};

/** Match the default formatting used by asset adoption through remark-stringify. */
export function serializeNodes(children: RootContent[]): string {
  return toMarkdown({ type: "root", children }, { extensions: [gfmToMarkdown()] }).trimEnd();
}

/** Convert every HTML block; choosing the article belongs to the caller. */
export function htmlToBlocks(reducedHtml: string): HtmlBlocks {
  const hast = fromHtml(reducedHtml);
  const titleNode = find(hast, "title");
  const title = titleNode ? text(titleNode).trim() || null : null;
  // toMdast clones the tree. Carry source-derived fallback labels on our owned HAST nodes.
  function annotate(node: Nodes, figure?: Element): void {
    if (node.type === "element") {
      if (node.tagName === "figure") figure = node;
      const caption = figure && find(figure, "figcaption");
      if (node.tagName === "img" && !node.properties.alt && caption) node.properties.alt = text(caption);
      if (["audio", "video", "iframe"].includes(node.tagName)
        && !node.properties.title && !node.properties.ariaLabel && caption) node.properties.title = text(caption);
    }
    if ("children" in node) for (const child of node.children) annotate(child, figure);
  }
  annotate(hast);
  const image: Handle = (state, node) => {
    const src = String(node.properties.src || "");
    if (!src.startsWith("images/")) return;
    const result = { type: "image" as const, url: src, title: null, alt: String(node.properties.alt || "") };
    state.patch(node, result);
    return result;
  };
  const media: Handle = (state, node) => {
    const src = String(node.properties.src || find(node, "source")?.properties.src || "");
    if (!src) return;
    let kind = node.tagName === "audio" ? "Audio" : "Video";
    if (node.tagName === "iframe") {
      const host = (() => { try { return new URL(src, "https://archive.invalid").hostname; } catch { return ""; } })();
      if (/(^|\.)(soundcloud\.com|spotify\.com)$/i.test(host)) kind = "Audio";
      else if (!/(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|wistia\.com|wistia\.net|loom\.com)$/i.test(host)) kind = "Embed";
    }
    const label = String(node.properties.title || node.properties.ariaLabel || "");
    const result = { type: "paragraph" as const, children: [{ type: "link" as const, url: src, title: null,
      children: [{ type: "text" as const, value: label ? `${kind}: ${label}` : kind }] }] };
    state.patch(node, result);
    return result;
  };
  let figureId = 0;
  const figure: Handle = (state, node) => {
    const id = ++figureId;
    const children = state.toFlow(state.all(node));
    for (const child of children) child.data = { ...child.data, figureId: id };
    return children;
  };
  const table: Handle = (state, node) => {
    const caption = find(node, "caption");
    const converted = defaultHandlers.table(state, node);
    return caption ? [...state.toFlow(state.all(caption)), converted] : converted;
  };
  const tree = toMdast(hast, { handlers: { head: () => undefined, img: image,
    audio: media, video: media, iframe: media, figure, table } }) as Root;
  const groupId = (node: RootContent) => (node.data as { figureId?: number } | undefined)?.figureId;
  const groups: RootContent[][] = [];
  for (const node of tree.children) {
    const previous = groups.at(-1);
    if (previous && groupId(node) && groupId(previous[0]) === groupId(node)) previous.push(node);
    else groups.push([node]);
  }
  const content = groups.map((nodes) => ({ nodes, markdown: serializeNodes(nodes) }))
    .filter(({ markdown }) => markdown.trim());
  return { title, blocks: content.map(({ markdown }) => markdown), blockNodes: content.map(({ nodes }) => nodes) };
}
