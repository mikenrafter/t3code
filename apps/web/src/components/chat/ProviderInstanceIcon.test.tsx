import { ProviderDriverKind } from "@t3tools/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { ClaudeAI, OpenRouterIcon } from "../Icons";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";

describe("ProviderInstanceIcon", () => {
  // A brand override must follow the theme and keep the instance initials off the logo.
  it("uses the selected brand and theme colors for a Claude-backed OpenRouter instance", () => {
    const html = renderToStaticMarkup(
      <ProviderInstanceIcon
        driverKind={ProviderDriverKind.make("claudeAgent")}
        displayName="OpenRouter"
        iconUrl="builtin:openrouter"
        iconClassName="text-foreground/80"
        showBadge
      />,
    );
    const openRouter = renderToStaticMarkup(
      <OpenRouterIcon className="size-5 shrink-0 text-black dark:text-white" aria-hidden />,
    );
    expect(html).toContain(openRouter);
    expect(html).not.toContain("leading-none");
  });

  // Object property names must never be treated as a bundled mark.
  it("falls back to the driver for an unknown built-in icon", () => {
    const html = renderToStaticMarkup(
      <ProviderInstanceIcon
        driverKind={ProviderDriverKind.make("claudeAgent")}
        displayName="Claude"
        iconUrl="builtin:constructor"
      />,
    );
    const claude = renderToStaticMarkup(<ClaudeAI className="size-5 shrink-0" aria-hidden />);
    expect(html).toContain(claude);
  });
});
