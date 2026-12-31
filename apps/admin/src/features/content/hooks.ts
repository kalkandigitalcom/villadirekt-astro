import { useQuery } from "@tanstack/react-query";
import { get } from "../../lib/api.ts";

export interface CategoryRow {
  id: string;
  name: string | null;
  slug: string | null;
  isActive: boolean;
  sortOrder: number;
  postCount: number;
  /** Yazıldığı diller. */
  locales?: string[];
}

export const useBlogCategories = () =>
  useQuery({
    queryKey: ["blog-categories"],
    queryFn: async () =>
      (
        await get<{ items: (CategoryRow & { nameTr?: string | null })[] }>("/blog/categories")
      ).items.map(({ nameTr, ...c }): CategoryRow => ({ ...c, name: nameTr ?? c.name })),
    staleTime: 60_000,
  });
