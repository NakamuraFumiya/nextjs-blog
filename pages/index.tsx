import { GetStaticProps } from "next";
import { Blog } from "../components/page/Blog/Blog";
import { getSortedPostsMeta, PostMeta } from "../lib/posts";

export const getStaticProps: GetStaticProps<{ posts: PostMeta[] }> = () => ({
  props: { posts: getSortedPostsMeta() },
});

export default Blog;
