import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { remark } from "remark";
import gfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { bundledLanguages, codeToHast } from "shiki";
import type { Element, Root, RootContent } from "hast";

const postsDirectory = path.join(process.cwd(), "posts");

const codeTheme = "catppuccin-latte";

const highlightLanguageOf = (node: RootContent): string | undefined => {
  if (node.type !== "element" || node.tagName !== "pre") return undefined;
  const code = node.children[0];
  if (code?.type !== "element" || code.tagName !== "code") return undefined;
  const language = (code.properties.className as string[] | undefined)
    ?.find((name) => name.startsWith("language-"))
    ?.slice("language-".length);
  // mermaid はクライアント側で図に描画するため、色付けせず元の code 要素のまま残す
  if (language === undefined || language === "mermaid") return undefined;
  return language in bundledLanguages ? language : undefined;
};

const textOf = (node: Element | RootContent): string =>
  node.type === "text"
    ? node.value
    : "children" in node
    ? node.children.map(textOf).join("")
    : "";

const highlightChildren = async (parent: Root | Element): Promise<void> => {
  parent.children = await Promise.all(
    parent.children.map(async (child) => {
      const language = highlightLanguageOf(child);
      if (language !== undefined) {
        const highlighted = await codeToHast(
          textOf(child).replace(/\n$/, ""),
          { lang: language, theme: codeTheme, rootStyle: false }
        );
        return highlighted.children[0] as Element;
      }
      if (child.type === "element") await highlightChildren(child);
      return child;
    })
  );
};

// サニタイズ後に色付けする。先に色付けすると shiki が付けた style 属性が
// サニタイズで消えるため。入力の生 HTML はこの時点で既に除去済み
const rehypeHighlight = () => highlightChildren;

export type PostMeta = {
  id: string;
  title: string;
  date: string;
  tags: string[];
};

export type Post = PostMeta & {
  contentHtml: string;
};

// frontmatter の date はクォート無しだと YAML が Date オブジェクトにしてしまい
// getStaticProps で JSON 化できないため、常に YYYY-MM-DD の文字列へ正規化する
const normalizeDate = (date: unknown): string => {
  if (date instanceof Date) {
    return date.toISOString().slice(0, 10);
  }
  return String(date ?? "");
};

const readPostMeta = (fileName: string): PostMeta => {
  const { data } = matter(
    fs.readFileSync(path.join(postsDirectory, fileName), "utf8")
  );
  return {
    id: fileName.replace(/\.md$/, ""),
    title: String(data.title ?? ""),
    date: normalizeDate(data.date),
    tags: (data.tags ?? []).map(String),
  };
};

const listPostFileNames = (): string[] =>
  fs.readdirSync(postsDirectory).filter((fileName) => fileName.endsWith(".md"));

export const getSortedPostsMeta = (): PostMeta[] =>
  listPostFileNames()
    .map(readPostMeta)
    .sort((a, b) => (a.date < b.date ? 1 : -1));

export const getAllTags = (): string[] =>
  Array.from(
    new Set(listPostFileNames().flatMap((fileName) => readPostMeta(fileName).tags))
  ).sort();

export const getPostsMetaByTag = (tag: string): PostMeta[] =>
  getSortedPostsMeta().filter((post) => post.tags.includes(tag));

export const getAllPostIds = (): string[] =>
  listPostFileNames().map((fileName) => fileName.replace(/\.md$/, ""));

export const getPostData = async (id: string): Promise<Post> => {
  const fileName = `${id}.md`;
  const { content } = matter(
    fs.readFileSync(path.join(postsDirectory, fileName), "utf8")
  );
  const processed = await remark()
    .use(gfm)
    .use(remarkRehype, {
      footnoteLabel: "脚注",
      footnoteBackContent: "\u21a9\ufe0e",
    })
    // 脚注の id には remark-rehype が既に user-content- を付けている。サニタイズでさらに
    // 付けるとリンク先の id とずれて、脚注番号と戻りリンクが飛ばなくなる
    .use(rehypeSanitize, { ...defaultSchema, clobberPrefix: "" })
    .use(rehypeHighlight)
    .use(rehypeStringify)
    .process(content);
  return {
    ...readPostMeta(fileName),
    contentHtml: processed.toString(),
  };
};
