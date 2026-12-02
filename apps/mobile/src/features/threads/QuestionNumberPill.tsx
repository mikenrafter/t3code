import { View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";

/**
 * The `Q-nn` pill of the question series design: monospace, bold, on the update tint (the theme's
 * blue pair). `muted` is the answered or replaced variant.
 */
export function QuestionNumberPill(props: {
  readonly number: string;
  readonly muted?: boolean;
  readonly className?: string;
}) {
  return (
    <View
      className={cn(
        "self-center rounded-md px-[5px] py-0.5",
        props.muted ? "bg-subtle-strong" : "bg-update",
        props.className,
      )}
    >
      <Text
        className={cn(
          "font-mono text-xs font-bold leading-none",
          props.muted ? "text-foreground-muted" : "text-update-foreground",
        )}
      >
        {props.number}
      </Text>
    </View>
  );
}
