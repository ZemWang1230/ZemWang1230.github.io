"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps } from "react";

export type SiteIconData = ComponentProps<typeof HugeiconsIcon>["icon"];

export function SiteIcon({
  icon,
  size = 20,
  strokeWidth = 1.5,
}: {
  icon: SiteIconData;
  size?: number;
  strokeWidth?: number;
}) {
  return (
    <HugeiconsIcon
      icon={icon}
      size={size}
      color="currentColor"
      strokeWidth={strokeWidth}
      aria-hidden="true"
    />
  );
}
