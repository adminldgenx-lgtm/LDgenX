import type {
  ContentNode,
  EditorialSummary,
  TextMark,
} from "../../supabase/functions/_shared/editorial.ts";

const normalized = (phrase: string) =>
  phrase.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
const escaped = (phrase: string) =>
  phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A phrase is eligible only when it identifies a single published article in the same language. */
export function articleLinkTargets(
  index: EditorialSummary[],
  locale: string,
  currentPath: string,
) {
  const destinations = new Map<string, Set<string>>();
  for (const article of index) {
    if (
      article.kind !== "article" ||
      article.status !== "published" ||
      article.locale !== locale
    )
      continue;
    for (const keyword of article.keywords ?? []) {
      const phrase = normalized(keyword);
      if (!phrase) continue;
      if (!destinations.has(phrase)) destinations.set(phrase, new Set());
      destinations.get(phrase)!.add(article.path);
    }
  }
  const targets = new Map<string, string>();
  for (const [phrase, paths] of destinations) {
    const path = [...paths][0];
    if (paths.size === 1 && path !== currentPath) targets.set(phrase, path);
  }
  return targets;
}

/** Apply links for rendering only. Authors keep their original text and manual links. */
export function linkArticleBody(
  body: ContentNode,
  index: EditorialSummary[],
  locale: string,
  currentPath: string,
) {
  const targets = articleLinkTargets(index, locale, currentPath);
  const linked = new Map<string, string>();
  if (!targets.size) return { body, linked };
  const used = new Set<string>();
  function collect(node: ContentNode) {
    for (const mark of node.marks ?? []) {
      if (mark.type !== "link" || !mark.attrs?.href) continue;
      const href = mark.attrs.href;
      const path =
        href.match(/^https:\/\/(?:www\.)?ldgenx\.fr(\/[^?#]*)/)?.[1] ??
        href.split(/[?#]/)[0];
      used.add(path.replace(/\/$/, ""));
    }
    node.content?.forEach(collect);
  }
  collect(body);
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}\\p{M}])(?:${[...targets.keys()]
      .sort((a, b) => b.length - a.length)
      .map((phrase) => escaped(phrase).replace(/ /g, "\\s+"))
      .join("|")})(?![\\p{L}\\p{N}\\p{M}])`,
    "giu",
  );
  function linkRun(run: ContentNode[]): ContentNode[] {
    if (!run.length) return [];
    const text = run.map((node) => node.text ?? "").join("");
    const ranges: { start: number; end: number; path: string }[] = [];
    for (const match of text.matchAll(pattern)) {
      const path = targets.get(normalized(match[0]));
      if (!path || used.has(path)) continue;
      ranges.push({
        start: match.index!,
        end: match.index! + match[0].length,
        path,
      });
      used.add(path);
      linked.set(path, match[0]);
    }
    if (!ranges.length) return run;
    let offset = 0;
    return run.flatMap((node) => {
      const value = node.text ?? "",
        end = offset + value.length;
      const pieces: ContentNode[] = [];
      let start = offset;
      const add = (until: number, marks = node.marks) => {
        if (until > start)
          pieces.push({
            ...node,
            text: value.slice(start - offset, until - offset),
            ...(marks ? { marks } : {}),
          });
        start = until;
      };
      for (const range of ranges) {
        if (range.end <= start || range.start >= end) continue;
        add(Math.max(start, range.start));
        const mark: TextMark = { type: "link", attrs: { href: range.path } };
        add(Math.min(range.end, end), [...(node.marks ?? []), mark]);
      }
      add(end);
      offset = end;
      return pieces;
    });
  }
  function visit(node: ContentNode): ContentNode {
    if (!node.content || node.type === "heading") return node;
    if (node.type !== "paragraph")
      return { ...node, content: node.content.map(visit) };
    const content: ContentNode[] = [];
    let run: ContentNode[] = [];
    for (const child of node.content) {
      if (
        child.type === "text" &&
        !child.marks?.some((mark) => mark.type === "link")
      )
        run.push(child);
      else {
        content.push(...linkRun(run), child);
        run = [];
      }
    }
    content.push(...linkRun(run));
    return { ...node, content };
  }
  return { body: visit(body), linked };
}
