export const TIMELINE_MINIMAP_MIN_ROOM_REM = 4;
export const TIMELINE_MINIMAP_RESERVED_ROOM_REM = 14.75;
const ITEM_SPACING = 8;

export function timelineMinimapNaturalHeight(itemCount: number): number {
  return Math.max(1, (itemCount - 1) * ITEM_SPACING);
}

export function timelineMinimapHeight(itemCount: number, viewportHeight: number): number {
  return Math.min(
    timelineMinimapNaturalHeight(itemCount),
    Math.max(
      TIMELINE_MINIMAP_MIN_ROOM_REM * 16,
      viewportHeight - TIMELINE_MINIMAP_RESERVED_ROOM_REM * 16,
    ),
  );
}
