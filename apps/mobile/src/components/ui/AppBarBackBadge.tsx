import { Pressable, View } from "react-native";

import { SymbolView, type AppSymbolName } from "./AppSymbol";
import { AppText } from "./AppText";
import type { AppBarProps } from "./AppBar.types";

export function AppBarBackBadge(props: {
  readonly badge: NonNullable<AppBarProps["backBadge"]>;
  readonly icon: AppSymbolName;
  readonly onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.badge.accessibilityLabel}
      className="size-12 items-center justify-center rounded-full"
      onPress={props.onPress}
    >
      <SymbolView name={props.icon} size={22} tintColorClassName="accent-header-foreground" />
      <View
        pointerEvents="none"
        className="absolute right-0.5 top-0.5 h-[17px] min-w-[17px] items-center justify-center rounded-full bg-red-600 px-1"
      >
        <AppText className="font-sans text-[10px] font-bold text-white">
          {props.badge.label}
        </AppText>
      </View>
    </Pressable>
  );
}
