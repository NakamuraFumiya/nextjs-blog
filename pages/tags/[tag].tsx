import { GetStaticPaths, GetStaticProps } from "next";
import { Blog } from "../../components/page/Blog/Blog";
import { getAllTags, getPostsMetaByTag, PostMeta } from "../../lib/posts";

export const getStaticPaths: GetStaticPaths = () => ({
  paths: getAllTags().map((tag) => ({ params: { tag } })),
  fallback: false,
});

export const getStaticProps: GetStaticProps<{
  posts: PostMeta[];
  heading: string;
}> = ({ params }) => ({
  props: {
    posts: getPostsMetaByTag(String(params?.tag)),
    heading: `#${String(params?.tag)}`,
  },
});

export default Blog;
