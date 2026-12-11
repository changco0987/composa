import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { Markdown } from "./Markdown.tsx";

it("renders only same-origin API and data images", () => {
  const { container } = render(<Markdown>{"![a](https://evil.test/p.png) ![b](/api/x.png) <img src=https://evil.test/q>"}</Markdown>);
  const srcs = [...container.querySelectorAll("img")].map((i) => i.getAttribute("src"));
  expect(srcs).toEqual(["/api/x.png"]);
  expect(container.textContent).toContain("[image: a]");
});
