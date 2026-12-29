import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { InfoTip } from "../components/glass/InfoTip";
import { TERMS } from "../lib/help";

function setup() {
  return render(
    <MemoryRouter>
      <p>Outside text</p>
      <InfoTip term="p95" />
    </MemoryRouter>,
  );
}

describe("InfoTip", () => {
  it("is closed at first and opens with a click", async () => {
    setup();
    const button = screen.getByRole("button", { name: "What is p95?" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("note")).toHaveTextContent(TERMS.p95.text);
  });

  it("links to the matching Help section", async () => {
    setup();
    await userEvent.click(screen.getByRole("button", { name: "What is p95?" }));
    expect(screen.getByRole("link", { name: "Learn more" })).toHaveAttribute("href", "/help#charts");
  });

  it("closes with Escape and when you click elsewhere", async () => {
    setup();
    const button = screen.getByRole("button", { name: "What is p95?" });

    await userEvent.click(button);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    await userEvent.click(button);
    await userEvent.click(screen.getByText("Outside text"));
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("works with the keyboard alone", async () => {
    setup();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("note")).toBeInTheDocument();
  });
});
