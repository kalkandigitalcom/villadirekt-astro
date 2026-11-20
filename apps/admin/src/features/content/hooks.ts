import { useQuery } from "@tanstack/react-query";
import { get } from "../../lib/api.ts";

export interface CategoryRow {
  id: string;
  name: string | null;
  slug: string | null;
  isActive: boolean;
  sortOrder: number;
  postCount: number;
}

export const useBlogCategories = () =>
  useQuery({
    queryKey: ["blog-categories"],
    queryFn: async () => (await get<{ items: CategoryRow[] }>("/blog/categories")).items,
    staleTime: 60_000,
  });
