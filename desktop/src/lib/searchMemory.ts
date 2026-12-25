import type { SearchResult } from "@/api/types";

/** Последний поиск: страница пересоздаётся при возврате «Назад». */
export const searchMemory: {
  query: string;
  text: string;
  result: SearchResult | null;
} = { query: "", text: "", result: null };
