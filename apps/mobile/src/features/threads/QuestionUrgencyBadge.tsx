import type { OrchestrationV2PendingQuestion } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { cn } from "../../lib/cn";

export function QuestionUrgencyBadge({ question, iconOnly = false }: {
  readonly question: Pick<OrchestrationV2PendingQuestion, "kind" | "urgency">;
  /** The icon alone, for rows under a header that already says the word. */
  readonly iconOnly?: boolean;
}) {
  const gt = useGT();
  const urgency =
    question.kind === "blocking" ? "blocking" : (question.urgency ?? "waiting");
  const badge = (
    {
      blocking: {
        icon: "exclamationmark.circle",
        tint: "accent-danger-foreground",
        tone: "text-danger-foreground",
        label: gt("Blocking"),
      },
      waiting: {
        icon: "clock",
        tint: "accent-warning-foreground",
        tone: "text-warning-foreground",
        label: gt("Waiting"),
      },
      default: {
        icon: "arrow.right.circle",
        tint: "accent-adaptive-emerald-700-300",
        tone: "text-adaptive-emerald-700-300",
        label: gt("Default", {
          $context: "question urgency, work can proceed with a fallback",
        }),
      },
    } as const
  )[urgency];
  return (
    <View
      className="flex-row items-center gap-1"
      {...(iconOnly ? { accessible: true, accessibilityLabel: badge.label } : {})}
    >
      <SymbolView name={badge.icon} size={13} tintColorClassName={badge.tint} type="monochrome" />
      {iconOnly ? null : (
        <Text className={cn("text-xs font-t3-bold", badge.tone)}>{badge.label}</Text>
      )}
    </View>
  );
}
