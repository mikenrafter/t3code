import * as Schema from "effect/Schema";
import { describe, expect, it } from "vite-plus/test";

import {
  ProviderInstanceConfig,
  ProviderInstanceEnvironmentVariable,
  resolveProviderInstanceIconUrl,
} from "./providerInstance.ts";

const decodeEnvironmentVariable = Schema.decodeUnknownSync(ProviderInstanceEnvironmentVariable);

describe("ProviderInstanceConfig", () => {
  it.each(["https://example.com/icon.png", "data:image/png;base64,AA==", "builtin:openrouter"])(
    "preserves a configured icon %s when decoding settings",
    (iconUrl) => {
      const decode = Schema.decodeUnknownSync(ProviderInstanceConfig);
      expect(decode({ driver: "claudeAgent", iconUrl }).iconUrl).toBe(iconUrl);
    },
  );

  it("resolves only bounded image URLs and known built-in icons", () => {
    expect(
      [
        "https://example.com/icon.png",
        "data:image/png;base64,AA==",
        "builtin:claudeAgent",
        "builtin:constructor",
        "builtin:",
        "http://example.com/icon.png",
        "data:text/html,content",
        "https://",
        "https://example.com/" + "x".repeat(2_048),
        "data:image/png;base64," + "A".repeat(65_536),
      ].map(resolveProviderInstanceIconUrl),
    ).toEqual([
      "https://example.com/icon.png",
      "data:image/png;base64,AA==",
      "builtin:claudeAgent",
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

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
