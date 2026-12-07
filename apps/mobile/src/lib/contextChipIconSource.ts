import { resolveBuiltinProviderIconKey, resolveProviderInstanceIconUrl } from "@t3tools/contracts";

import type { ContextChipIconRef } from "./composerChipPresentation";
import { CONTEXT_CHIP_ICON_SOURCES, PROVIDER_CHIP_ICONS } from "./contextChipIcons.generated";
import { markdownFileIconSource, markdownIconAssetUri } from "./markdownFileIcons";

export function contextChipIconSource(icon: ContextChipIconRef) {
  return icon.kind === "chip"
    ? CONTEXT_CHIP_ICON_SOURCES[icon.name]
    : markdownFileIconSource(icon.name);
}

export function contextChipIconUri(icon: ContextChipIconRef): string | null {
  return markdownIconAssetUri(contextChipIconSource(icon)) ?? null;
}

// ACP registry icons are SVG, which native chips cannot decode.
const isRasterIconUrl = (url: string | undefined): url is string =>
  url !== undefined && url !== "" && !/\.svg(?:$|[?#])/iu.test(url);

/** A provider's own raster image, else its bundled logo, else a generic glyph; colored logos carry an accent. */
export function modelChipIcon(model: {
  readonly driver: string;
  readonly iconUrl?: string | undefined;
  readonly instanceIconUrl?: string | undefined;
}): (typeof PROVIDER_CHIP_ICONS)[string] {
  const builtinKey = resolveBuiltinProviderIconKey(model.instanceIconUrl);
  const builtinIcon = builtinKey === null ? undefined : PROVIDER_CHIP_ICONS[builtinKey];
  if (builtinIcon) return builtinIcon;

  const instanceIconUrl =
    builtinKey === null
      ? (resolveProviderInstanceIconUrl(model.instanceIconUrl) ?? undefined)
      : undefined;
  if (isRasterIconUrl(instanceIconUrl) && !/^data:image\/svg\+xml[;,]/i.test(instanceIconUrl)) {
    return { source: { uri: instanceIconUrl }, tintsIcon: false };
  }
  if (isRasterIconUrl(model.iconUrl)) return { source: { uri: model.iconUrl }, tintsIcon: false };
  return (
    PROVIDER_CHIP_ICONS[model.driver] ?? { source: CONTEXT_CHIP_ICON_SOURCES.bot, tintsIcon: true }
  );
}

export function modelChipIconUri(model: Parameters<typeof modelChipIcon>[0]): string | null {
  return markdownIconAssetUri(modelChipIcon(model).source) ?? null;
}
