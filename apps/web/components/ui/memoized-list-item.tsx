"use client";

import { memo, type ReactNode } from "react";

function ListItem<T>({ item, index = 0, render }: Readonly<{ item: T; index?: number; render: (item: T, index: number) => ReactNode }>) {
  return render(item, index);
}

/** Keep unchanged rows out of unrelated workspace renders. */
export const MemoizedListItem = memo(ListItem) as typeof ListItem;
