import type { ReactNode } from "react";
import Animated from "react-native-reanimated";

import { arrive, STAGGER_MS } from "@/theme/motion";

/** One block of a result sheet, arriving after the blocks above it. */
export function Rise({
  index,
  children,
}: {
  index: number;
  children: ReactNode;
}) {
  return (
    <Animated.View entering={arrive(index * STAGGER_MS)}>
      {children}
    </Animated.View>
  );
}
