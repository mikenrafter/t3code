import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  normalizeProviderIconUrl,
  ProviderInstanceConfig,
  ProviderInstanceEnvironmentVariable,
} from "./providerInstance.ts";

import { ServerProvider } from "./server.ts";

const decodeEnvironmentVariable = Schema.decodeUnknownSync(ProviderInstanceEnvironmentVariable);

describe("ProviderInstanceEnvironmentVariable", () => {
  it("treats a stored reference as sensitive even when the flag is missing or false", () => {
    const secret = { provider: "onepassword", reference: "op://Private/item/field" };
    expect(decodeEnvironmentVariable({ name: "API_KEY", secret })).toMatchObject({
      value: secret,
      sensitive: true,
    });
    expect(decodeEnvironmentVariable({ name: "API_KEY", sensitive: false, secret }).sensitive).toBe(
      true,
    );
  });
});

const decodeInstance = Schema.decodeUnknownSync(ProviderInstanceConfig);
const encodeInstance = Schema.encodeSync(ProviderInstanceConfig);
const decodeSnapshotIconUrl = Schema.decodeSync(ServerProvider.fields.iconUrl);

describe("provider instance icons", () => {
  it("round trips an icon independently of the driver config", () => {
    const instance = decodeInstance({
      driver: "acpRegistry",
      iconUrl: "https://example.com/custom-icon.png",
      config: { source: "local", commandPath: "custom-agent", args: ["acp"] },
    });
    expect(encodeInstance(instance)).toEqual(instance);
    expect(normalizeProviderIconUrl("  https://example.com/custom-icon.png  ")).toBe(
      instance.iconUrl,
    );
  });

  // Data images must survive the snapshot wire limit as well as settings validation.
  it.each([
    "builtin:openrouter",
    `data:image/svg+xml,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%3E${" ".repeat(2_048)}%3C/svg%3E`,
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a3ZkAAAAASUVORK5CYII=",
  ])("keeps valid icon references in settings and snapshots", (iconUrl) => {
    expect(normalizeProviderIconUrl(`  ${iconUrl}  `)).toBe(iconUrl);
    expect(decodeInstance({ driver: "claudeAgent", iconUrl }).iconUrl).toBe(iconUrl);
    expect(decodeSnapshotIconUrl(iconUrl)).toBe(iconUrl);
  });

  it.each([
    "",
    "file:///tmp/icon.png",
    "javascript:alert(1)",
    "data:text/html;base64,PGgxPg==",
    "data:image/png;base64,!",
    "data:image/png;base64,",
    "builtin:constructor",
    `data:image/png;base64,${"A".repeat(65_536)}`,
    "http://example.com/icon.png",
    "https://user:secret@example.com/icon.png",
    `https://example.com/${"x".repeat(2048)}`,
  ])("rejects an unusable icon URL %s", (iconUrl) => {
    expect(normalizeProviderIconUrl(iconUrl)).toBeNull();
    expect(() => decodeInstance({ driver: "codex", iconUrl })).toThrow();
  });

  it("accepts existing instances without an icon", () => {
    expect(decodeInstance({ driver: "codex" }).iconUrl).toBeUndefined();
  });
});
