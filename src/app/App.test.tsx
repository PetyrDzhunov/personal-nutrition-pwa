import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "./App";

describe("App", () => {
  it("renders the home screen and primary navigation", () => {
    render(<App />);

    expect(
      screen.getByRole("heading", { level: 1, name: /Яснота за всеки ден/i }),
    ).toBeInTheDocument();
    const desktopNav = screen.getByRole("navigation", { name: "Основна навигация" });
    const mobileNav = screen.getByRole("navigation", { name: "Мобилна навигация" });
    expect(within(desktopNav).getByRole("link", { name: "Дневник" })).toBeInTheDocument();
    expect(within(desktopNav).getByRole("link", { name: "Храни" })).toBeInTheDocument();
    expect(within(desktopNav).getByRole("link", { name: "Напредък" })).toBeInTheDocument();
    expect(within(mobileNav).getByRole("link", { name: "План" })).toBeInTheDocument();
  });
});
