import Link from "next/link";
import styled from "styled-components";

const NavWrapper = styled.nav`
  display: flex;
  column-gap: 1.5rem;
  @media screen and (max-width: 767px) {
    padding: 1.2rem 1.5rem 0;
  }
  @media screen and (min-width: 768px) {
    padding: 2rem 5rem 0;
  }
  @media screen and (min-width: 1920px) {
    padding: 2rem 20rem 0;
  }
`;

const NavLink = styled(Link)`
  color: var(--ctp-text);
  text-decoration: none;
  letter-spacing: 0.14rem;
  font-size: 1rem;
  &:hover {
    opacity: 0.5;
    transition: 0.4s;
  }
`;

export const Nav = () => (
  <NavWrapper>
    <NavLink href="/">blog</NavLink>
    <NavLink href="/about">about</NavLink>
  </NavWrapper>
);
