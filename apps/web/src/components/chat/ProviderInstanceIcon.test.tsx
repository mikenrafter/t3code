import { ProviderDriverKind } from "@t3tools/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vite-plus/test";

import { ClaudeAI, OpenRouterIcon } from "../Icons";
import {
  ProviderInstanceIcon,
  resolveProviderInstanceAcpRegistryIconUrl,
} from "./ProviderInstanceIcon";

describe("resolveProviderInstanceAcpRegistryIconUrl", () => {
  it("uses allowlisted catalog metadata and rejects untrusted overrides", () => {
    expect(
      resolveProviderInstanceAcpRegistryIconUrl({
        driverKind: ProviderDriverKind.make("acpRegistry"),
        agentId: "kilo",
        iconUrl: "https://cdn.agentclientprotocol.com/registry/icons/kilo.svg",
      }),
    ).toBe("https://cdn.agentclientprotocol.com/registry/icons/kilo.svg");
    expect(
      resolveProviderInstanceAcpRegistryIconUrl({
        driverKind: ProviderDriverKind.make("acpRegistry"),
        agentId: "generic-agent",
        iconUrl: "https://example.com/not-official.svg",
      }),
    ).toBe("https://cdn.agentclientprotocol.com/registry/v1/latest/generic-agent.svg");
  });
});

describe("ProviderInstanceIcon", () => {
  it("uses the selected brand and theme colors for a Claude-backed OpenRouter instance", () => {
    const html = renderToStaticMarkup(
      <ProviderInstanceIcon
        driverKind={ProviderDriverKind.make("claudeAgent")}
        displayName="OpenRouter"
        iconUrl="builtin:openrouter"
        iconClassName="text-foreground/80"
      />,
    );
    const openRouter = renderToStaticMarkup(
      <OpenRouterIcon className="size-5 shrink-0 text-black dark:text-white" aria-hidden />,
    );
    expect(html).toContain(openRouter);
  });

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
