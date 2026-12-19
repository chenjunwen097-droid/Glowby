/**
 * Structured rich-text blocks carried by the MaMai SSE `done` event
 * (spec.md §2.3.9 / §4: 表格/选择题/草稿卡 JSON). The FE-02 contract types
 * them as `unknown[]`; this module is the client-side validation boundary —
 * malformed or unknown blocks are dropped, never rendered raw.
 * No block may carry emotion labels or numeric relationship scores (ADR-0005).
 */
export interface ComparisonTableBlock {
  type: 'comparison_table';
  title?: string;
  columns: string[];
  rows: string[][];
}

export interface IcebergChoiceOption {
  id: string;
  label: string;
  hint?: string;
}

export interface IcebergChoiceBlock {
  type: 'iceberg_choice';
  prompt: string;
  options: IcebergChoiceOption[];
}

export interface DraftCardBlock {
  type: 'draft_card';
  title?: string;
  text: string;
}

export type MaMaiStructuredBlock = ComparisonTableBlock | IcebergChoiceBlock | DraftCardBlock;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    return null;
  }
  return value as string[];
}

function parseBlock(raw: unknown): MaMaiStructuredBlock | null {
  if (!isRecord(raw)) {
    return null;
  }
  switch (raw.type) {
    case 'comparison_table': {
      const columns = stringArray(raw.columns);
      if (!columns || columns.length === 0 || !Array.isArray(raw.rows)) {
        return null;
      }
      const rows: string[][] = [];
      for (const row of raw.rows) {
        const cells = stringArray(row);
        if (!cells) {
          return null;
        }
        rows.push(cells);
      }
      return {
        type: 'comparison_table',
        title: typeof raw.title === 'string' ? raw.title : undefined,
        columns,
        rows,
      };
    }
    case 'iceberg_choice': {
      if (typeof raw.prompt !== 'string' || !Array.isArray(raw.options)) {
        return null;
      }
      const options: IcebergChoiceOption[] = [];
      for (const option of raw.options) {
        if (!isRecord(option) || typeof option.id !== 'string' || typeof option.label !== 'string') {
          return null;
        }
        options.push({
          id: option.id,
          label: option.label,
          hint: typeof option.hint === 'string' ? option.hint : undefined,
        });
      }
      if (options.length === 0) {
        return null;
      }
      return { type: 'iceberg_choice', prompt: raw.prompt, options };
    }
    case 'draft_card': {
      if (typeof raw.text !== 'string' || raw.text.trim().length === 0) {
        return null;
      }
      return {
        type: 'draft_card',
        title: typeof raw.title === 'string' ? raw.title : undefined,
        text: raw.text,
      };
    }
    default:
      return null;
  }
}

export function parseStructuredBlocks(raw: unknown): MaMaiStructuredBlock[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const blocks: MaMaiStructuredBlock[] = [];
  for (const item of raw) {
    const block = parseBlock(item);
    if (block) {
      blocks.push(block);
    }
  }
  return blocks;
}
