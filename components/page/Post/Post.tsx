import { useEffect, useRef } from "react";
import styled from "styled-components";
import { Header } from "../../functional/Header/Head";
import { Nav } from "../../ui/Nav/Nav";
import { TagLink } from "../../ui/Tag/TagLink";
import { Post as PostData } from "../../../lib/posts";

const Body = styled.div`
  @media screen and (max-width: 767px) {
    padding: 1rem 1.5rem 3.6rem;
  }
  @media screen and (min-width: 768px) {
    padding: 2rem 5rem 10rem;
    max-width: 48rem;
  }
  @media screen and (min-width: 1920px) {
    padding: 2rem 20rem 10rem;
    max-width: 68rem;
  }
`;

const Title = styled.h1`
  color: var(--ctp-text);
  letter-spacing: 0.14rem;
  margin-top: 2rem;
  margin-bottom: 0.5rem;
  font-size: 1.5rem;
  line-height: 1.5;
  @media screen and (min-width: 769px) {
    font-size: 2.0625rem;
  }
`;

const PostMetaRow = styled.div`
  display: flex;
  column-gap: 1rem;
  align-items: baseline;
  margin-bottom: 2.5rem;
`;

const PostDate = styled.span`
  color: var(--ctp-subtext1);
  font-size: 0.95rem;
`;

const Article = styled.article`
  color: var(--ctp-text);
  line-height: 1.9;
  font-weight: 300;
  letter-spacing: 0.05rem;

  h1,
  h2,
  h3 {
    color: var(--ctp-text);
    letter-spacing: 0.1rem;
    margin-top: 2.5rem;
    margin-bottom: 1rem;
    line-height: 1.5;
  }

  h1 {
    font-size: 1.7em;
  }

  h2 {
    font-size: 1.5em;
  }

  h3 {
    font-size: 1.3em;
  }

  @media screen and (max-width: 576px) {
    h1 {
      font-size: 1.6em;
    }
    h2 {
      font-size: 1.4em;
    }
    h3 {
      font-size: 1.2em;
    }
  }

  ul,
  ol {
    line-height: 1.7;
  }

  a {
    color: var(--ctp-mauve);
  }

  code {
    background: var(--ctp-crust);
    border-radius: 4px;
    padding: 0.15rem 0.4rem;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas,
      "Liberation Mono", monospace;
    font-size: 0.85em;
    letter-spacing: 0;
    overflow-wrap: anywhere;
  }

  pre {
    background: var(--ctp-base);
    border: 1px solid var(--ctp-surface1);
    border-radius: 8px;
    padding: 1rem 1.2rem;
    white-space: pre-wrap;
    /* 単語の切れ目で折り返すと「RUN --」の直後で改行され、オプションが行頭に来て読みにくい */
    word-break: break-all;

    code {
      background: none;
      padding: 0;
      font-size: 0.9em;
      @media screen and (max-width: 576px) {
        font-size: 0.85em;
      }
    }

    /* shiki のテーマはコメント等をイタリックにするが、日本語の斜体は読みにくい。
       インライン style で付くため !important でしか打ち消せない */
    span {
      font-style: normal !important;
    }
  }

  blockquote {
    border-left: 3px solid var(--ctp-overlay0);
    margin-left: 0;
    padding-left: 1rem;
    color: var(--ctp-subtext1);
    font-size: 0.97em;
  }

  img {
    display: block;
    max-width: 100%;
    height: auto;
    margin: 2rem auto;
  }

  table {
    border-collapse: collapse;
    margin: 1.5rem 0;
    font-size: 0.95em;
    line-height: 1.5;
  }

  th,
  td {
    border: 1px solid var(--ctp-surface1);
    padding: 0.5rem 0.9rem;
    text-align: left;
    vertical-align: top;
    @media screen and (max-width: 767px) {
      padding: 0.4rem 0.6rem;
    }
  }

  th:first-child,
  td:first-child {
    min-width: 5em;
  }

  th {
    color: var(--ctp-text);
    font-weight: 500;
    background: var(--ctp-mantle);
  }

  .mermaid {
    margin: 1.5rem 0;
    text-align: center;
  }

  section[data-footnotes] {
    margin-top: 3rem;
    border-top: 1px solid var(--ctp-surface1);
    color: var(--ctp-subtext1);
    font-size: 0.9em;
    line-height: 1.7;

    h2 {
      font-size: 0.9375rem;
      font-weight: 700;
      color: var(--ctp-subtext1);
      margin: 1.5rem 0 0.5rem;
    }

    li {
      overflow-wrap: anywhere;
    }

    p {
      margin: 0.3rem 0;
    }
  }

  [data-footnote-backref] {
    text-decoration: none;
  }
`;

export const Post = ({ post }: { post: PostData }) => {
  const articleRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const codes = articleRef.current.querySelectorAll<HTMLElement>(
      "pre > code.language-mermaid"
    );
    if (codes.length === 0) {
      return;
    }
    const nodes = Array.from(codes).map((code) => {
      const container = document.createElement("div");
      container.className = "mermaid";
      container.textContent = code.textContent;
      code.parentElement.replaceWith(container);
      return container;
    });
    Promise.all([
      import("mermaid"),
      // mermaid は d3 経由でしか d3-transition を読まず、webpack がそれを不要と判断して外すため、
      // 図の上にマウスを乗せると mermaid 内部で transition が無いというエラーになる
      import("d3-transition"),
    ]).then(([{ default: mermaid }]) => {
      const rootStyle = getComputedStyle(document.documentElement);
      const ctp = (name: string) =>
        rootStyle.getPropertyValue(`--ctp-${name}`).trim();
      mermaid.initialize({
        startOnLoad: false,
        theme: "base",
        themeVariables: {
          background: ctp("base"),
          mainBkg: ctp("base"),
          nodeBorder: ctp("lavender"),
          nodeTextColor: ctp("text"),
          textColor: ctp("text"),
          titleColor: ctp("text"),
          clusterBkg: ctp("mantle"),
          clusterBorder: ctp("surface1"),
          lineColor: ctp("subtext0"),
          arrowheadColor: ctp("subtext0"),
          edgeLabelBackground: ctp("base"),
        },
        themeCSS: `
          .root .root .root .cluster rect { fill: ${ctp(
            "crust"
          )}; stroke: ${ctp("surface2")}; }
          .root .root .root .root .cluster rect { fill: ${ctp("mantle")}; }
        `,
        flowchart: { subGraphTitleMargin: { top: 8, bottom: 8 } },
      });
      mermaid.run({ nodes });
    });
  }, [post.contentHtml]);

  return (
    <>
      <Header title={post.title} />
      <Nav />
      <Body>
        <Title>{post.title}</Title>
        <PostMetaRow>
          <PostDate>{post.date}</PostDate>
          {post.tags.map((tag) => (
            <TagLink key={tag} tag={tag} />
          ))}
        </PostMetaRow>
        <Article
          ref={articleRef}
          dangerouslySetInnerHTML={{ __html: post.contentHtml }}
        />
      </Body>
    </>
  );
};
