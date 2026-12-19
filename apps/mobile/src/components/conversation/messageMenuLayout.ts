export interface MessageAnchorRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComputeMessageMenuPositionInput {
  anchor: MessageAnchorRect;
  menuSize: { width: number; height: number };
  screen: { width: number; height: number };
  insets: { top: number; bottom: number };
  isOwn: boolean;
  headerHeight?: number;
}

export interface MessageMenuPosition {
  left: number;
  top: number;
  placement: 'above' | 'below';
  /** Arrow center X relative to the menu card's left edge. */
  arrowLeft: number;
}

export const MENU_GAP = 8;
export const MENU_MARGIN = 12;
export const ARROW_SIZE = 10;

/**
 * Pure WeChat-style anchored popover positioning helper:
 * - Default: places the menu ABOVE the pressed message bubble.
 * - Top avoidance: flips BELOW when above placement would overlap status bar / header.
 * - Tall bubble / compact screen safety: clamps vertically & horizontally within safe bounds.
 */
export function computeMessageMenuPosition(
  input: ComputeMessageMenuPositionInput,
): MessageMenuPosition {
  const { anchor, menuSize, screen, insets, isOwn } = input;
  const headerHeight = input.headerHeight ?? 56;
  const minTop = insets.top + headerHeight + MENU_GAP;
  const maxBottom = screen.height - insets.bottom - MENU_MARGIN;

  const preferredTop = anchor.y - menuSize.height - MENU_GAP;
  const belowTop = anchor.y + anchor.height + MENU_GAP;

  let placement: 'above' | 'below' = 'above';
  let top = preferredTop;

  if (preferredTop < minTop) {
    placement = 'below';
    top = belowTop;
  }

  // Clamp vertically for very tall bubbles or compact phone heights.
  const maxTop = Math.max(minTop, maxBottom - menuSize.height);
  top = Math.max(minTop, Math.min(top, maxTop));

  // Align menu flush with the bubble's outer edge (right for own, left for partner).
  const preferredLeft = isOwn
    ? anchor.x + anchor.width - menuSize.width
    : anchor.x;
  const maxLeft = Math.max(MENU_MARGIN, screen.width - menuSize.width - MENU_MARGIN);
  const left = Math.max(MENU_MARGIN, Math.min(preferredLeft, maxLeft));

  const bubbleCenterX = anchor.x + anchor.width / 2;
  const rawArrowLeft = bubbleCenterX - left - ARROW_SIZE / 2;
  const arrowLeft = Math.max(16, Math.min(rawArrowLeft, menuSize.width - 16 - ARROW_SIZE));

  return { left, top, placement, arrowLeft };
}
