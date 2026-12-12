import fs from "fs";
import path from "path";
import matter from "gray-matter";
import { remark } from "remark";
import html from "remark-html";
import gfm from "remark-gfm";

const postsDirectory = path.join(process.cwd(), "posts");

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
  const processed = await remark().use(gfm).use(html).process(content);
  return {
    ...readPostMeta(fileName),
    contentHtml: processed.toString(),
  };
};
