import { useEffect, useRef } from "react";
import styled from "styled-components";
import { Header } from "../../functional/Header/Head";
import { Nav } from "../../ui/Nav/Nav";
import { TagLink } from "../../ui/Tag/TagLink";
import { Post as PostData } from "../../../lib/posts";

const figureColors = {
  panel: "#1e1e2e",
  cluster: "#181825",
  clusterBorder: "#45475a",
  nestedCluster: "#11111b",
  nestedClusterBorder: "#585b70",
  node: "#313244",
  nodeBorder: "#b4befe",
  text: "#cdd6f4",
  line: "#a6adc8",
};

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
  color: white;
  letter-spacing: 0.14rem;
  margin-top: 2rem;
  margin-bottom: 0.5rem;
  @media screen and (max-width: 767px) {
    font-size: 1.4rem;
  }
  @media screen and (min-width: 768px) {
    font-size: 1.8rem;
  }
`;

const PostMetaRow = styled.div`
  display: flex;
  column-gap: 1rem;
  align-items: baseline;
  margin-bottom: 2.5rem;
`;

const PostDate = styled.span`
  color: #bbbbbb;
  font-size: 0.95rem;
`;

const Article = styled.article`
  color: #dddddd;
  line-height: 1.9;
  font-weight: 300;
  letter-spacing: 0.05rem;

  h1,
  h2,
  h3 {
    color: white;
    letter-spacing: 0.1rem;
    margin-top: 2.5rem;
    margin-bottom: 1rem;
  }

  a {
    color: #bce2e8;
  }

  code {
    background: rgba(0, 0, 0, 0.35);
    border-radius: 4px;
    padding: 0.15rem 0.4rem;
    font-size: 0.9em;
  }

  pre {
    background: rgba(0, 0, 0, 0.35);
    border-radius: 8px;
    padding: 1rem 1.2rem;
    overflow-x: auto;

    code {
      background: none;
      padding: 0;
    }
  }

  blockquote {
    border-left: 3px solid #bbbbbb;
    margin-left: 0;
    padding-left: 1rem;
    color: #bbbbbb;
  }

  img {
    max-width: 100%;
  }

  table {
    display: block;
    overflow-x: auto;
    border-collapse: collapse;
    margin: 1.5rem 0;
  }

  th,
  td {
    border: 1px solid rgba(255, 255, 255, 0.3);
    padding: 0.5rem 0.9rem;
    text-align: left;
    vertical-align: top;
  }

  th {
    color: white;
    font-weight: 500;
    background: rgba(0, 0, 0, 0.35);
    white-space: nowrap;
  }

  .mermaid {
    margin: 1.5rem 0;
    text-align: center;
    background: ${figureColors.panel};
    border-radius: 8px;
    @media screen and (max-width: 767px) {
      /* 左右を詰めているのは、390px 幅で一番横に広い図でも文字が 11px を下回らないようにするため */
      padding: 1rem 0.375rem;
    }
    @media screen and (min-width: 768px) {
      padding: 1.5rem;
    }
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
      mermaid.initialize({
        startOnLoad: false,
        theme: "base",
        themeVariables: {
          background: figureColors.panel,
          mainBkg: figureColors.node,
          nodeBorder: figureColors.nodeBorder,
          nodeTextColor: figureColors.text,
          textColor: figureColors.text,
          titleColor: figureColors.text,
          clusterBkg: figureColors.cluster,
          clusterBorder: figureColors.clusterBorder,
          lineColor: figureColors.line,
          arrowheadColor: figureColors.line,
          edgeLabelBackground: figureColors.panel,
        },
        themeCSS: `
          .root .root .root .cluster rect { fill: ${figureColors.nestedCluster}; stroke: ${figureColors.nestedClusterBorder}; }
          .root .root .root .root .cluster rect { fill: ${figureColors.cluster}; }
        `,
        flowchart: {
          diagramPadding: 2,
          subGraphTitleMargin: { top: 8, bottom: 8 },
        },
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
