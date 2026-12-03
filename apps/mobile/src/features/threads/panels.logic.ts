export function radarPoint(size: number, axes: number, index: number, score: number) {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / axes;
  const center = size / 2;
  const radius = ((center - 2) * score) / 10;
  return [center + Math.cos(angle) * radius, center + Math.sin(angle) * radius] as const;
}

export function isPanelViewNavigation(signedUrl: string, destination: string): boolean {
  return signedUrl.split("#", 1)[0] === destination.split("#", 1)[0];
}

export const THREAD_STATUS_BAR_HEIGHT = 38;
