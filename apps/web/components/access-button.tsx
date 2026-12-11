"use client";
import type { ComponentProps } from "react";
import { Button as BaseButton } from "@/components/ui/button";
import { useAccess, useCan } from "@/components/access-provider";
import { hasPermission } from "@fourth-piramida/access";
export function Button({ permission, permissions, ownerOnly, ...props }: ComponentProps<typeof BaseButton> & { permission?: string; permissions?: readonly string[]; ownerOnly?: boolean }) {
  const can = useCan(permission ?? ""), access = useAccess();
  if (permission && !can || permissions && access && !permissions.some(key => hasPermission(access, key)) || ownerOnly && access && !access.owner) return null;
  return <BaseButton {...props} />;
}
