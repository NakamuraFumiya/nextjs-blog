import Link from "next/link";
import styled from "styled-components";
import { Header } from "../../functional/Header/Head";
import { Nav } from "../../ui/Nav/Nav";
import { TagLink } from "../../ui/Tag/TagLink";
import { PostMeta } from "../../../lib/posts";

const Body = styled.div`
  @media screen and (max-width: 767px) {
    padding: 1rem 1.5rem 3.6rem;
  }
  @media screen and (min-width: 768px) {
    padding: 2rem 5rem 10rem;
  }
  @media screen and (min-width: 1920px) {
    padding: 2rem 20rem 10rem;
  }
`;

const Year = styled.h2`
  color: var(--ctp-text);
  letter-spacing: 0.14rem;
  margin-top: 2.5rem;
  margin-bottom: 1rem;
  @media screen and (max-width: 767px) {
    font-size: 1.2rem;
  }
  @media screen and (min-width: 768px) {
    font-size: 1.4rem;
  }
`;

const PostList = styled.ul`
  margin: 0;
  padding: 0;
`;

const PostRow = styled.li`
  display: flex;
  align-items: baseline;
  column-gap: 1.5rem;
  line-height: 2.2;
  list-style: none;
  @media screen and (max-width: 767px) {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    margin-bottom: 0.75rem;
  }
`;

const PostDate = styled.span`
  color: var(--ctp-subtext1);
  flex-shrink: 0;
  font-size: 0.95rem;
`;

const PostLink = styled(Link)`
  color: var(--ctp-text);
  text-decoration: none;
  letter-spacing: 0.05rem;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  &:hover {
    color: var(--ctp-mauve);
    transition: 0.4s;
  }
`;

const Heading = styled.h1`
  color: var(--ctp-text);
  letter-spacing: 0.14rem;
  margin-top: 1.5rem;
  margin-bottom: 0;
  @media screen and (max-width: 767px) {
    font-size: 1.4rem;
  }
  @media screen and (min-width: 768px) {
    font-size: 1.8rem;
  }
`;

const Tags = styled.span`
  display: flex;
  column-gap: 0.6rem;
  align-items: baseline;
  flex-shrink: 0;
  @media screen and (max-width: 767px) {
    grid-column: 2;
    flex-wrap: wrap;
    line-height: 1.4;
  }
`;

const groupByYear = (posts: PostMeta[]): [string, PostMeta[]][] => {
  const grouped = new Map<string, PostMeta[]>();
  posts.forEach((post) => {
    const year = post.date.slice(0, 4);
    grouped.set(year, [...(grouped.get(year) ?? []), post]);
  });
  return Array.from(grouped.entries());
};

export const Blog = ({
  posts,
  heading,
}: {
  posts: PostMeta[];
  heading?: string;
}) => (
  <>
    <Header title={heading} />
    <Nav />
    <Body>
      {heading && <Heading>{heading}</Heading>}
      {groupByYear(posts).map(([year, postsInYear]) => (
        <section key={year}>
          <Year>{year}</Year>
          <PostList>
            {postsInYear.map((post) => (
              <PostRow key={post.id}>
                <PostDate>{post.date}</PostDate>
                <PostLink href={`/posts/${post.id}`} title={post.title}>
                  {post.title}
                </PostLink>
                <Tags>
                  {post.tags.map((tag) => (
                    <TagLink key={tag} tag={tag} />
                  ))}
                </Tags>
              </PostRow>
            ))}
          </PostList>
        </section>
      ))}
    </Body>
  </>
);
