import { GetStaticPaths, GetStaticProps } from "next";
import { Post } from "../../components/page/Post/Post";
import { getAllPostIds, getPostData, Post as PostData } from "../../lib/posts";

export const getStaticPaths: GetStaticPaths = () => ({
  paths: getAllPostIds().map((id) => ({ params: { id } })),
  fallback: false,
});

export const getStaticProps: GetStaticProps<{ post: PostData }> = async ({
  params,
}) => ({
  props: { post: await getPostData(String(params?.id)) },
});

export default Post;
