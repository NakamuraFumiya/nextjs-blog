import Link from "next/link";
import styled from "styled-components";

const TagAnchor = styled(Link)`
  color: var(--ctp-subtext1);
  text-decoration: none;
  font-size: 0.85rem;
  letter-spacing: 0.05rem;
  &:hover {
    color: var(--ctp-mauve);
    transition: 0.4s;
  }
`;

export const TagLink = ({ tag }: { tag: string }) => (
  <TagAnchor href={`/tags/${encodeURIComponent(tag)}`}>#{tag}</TagAnchor>
);
