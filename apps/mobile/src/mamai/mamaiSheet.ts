import { THEME_TOKENS, type ThemeMode } from '../theme/tokens';

/** MaMaiSheet covers ~85%–90% of screen height, partner header stays visible (spec.md §2.3.7). */
export const MAMAI_SHEET_HEIGHT_RATIO = 0.88;

export interface MaMaiSheetStyleContract {
  height: number;
  backgroundColor: string;
}

/**
 * Pure style contract for the MaMaiSheet content surface. The host drawer
 * shell belongs to FE-07 (/conversation); this content contract guarantees
 * the opaque background (no underlying-text ghosting, spec.md §6) and the
 * explicit height the shell should mount it at.
 */
export function mamaiSheetStyleContract(
  screenHeight: number,
  mode: ThemeMode,
): MaMaiSheetStyleContract {
  return {
    height: Math.round(screenHeight * MAMAI_SHEET_HEIGHT_RATIO),
    backgroundColor: THEME_TOKENS[mode].overlayOpaqueBg,
  };
}
