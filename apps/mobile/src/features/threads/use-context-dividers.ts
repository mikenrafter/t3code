import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentThreadStructure } from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import {
  deriveContextUsageDividers,
  type ContextUsageDivider,
} from "@t3tools/shared/contextUsageDividers";
import { Atom } from "effect/reactivity";
import { environmentThreadDetails } from "../../state/threads";

const emptyThread = Atom.make<EnvironmentThreadStructure | null>(null);
const cache = new WeakMap<
  EnvironmentThreadStructure["projection"],
  ReadonlyArray<ContextUsageDivider>
>();
const empty: ReadonlyArray<ContextUsageDivider> = [];

function selectDividers(thread: EnvironmentThreadStructure | null) {
  if (thread === null) return empty;
  const projection = thread.projection;
  const turns = projection.providerTurns;
  let dividers = cache.get(projection);
  if (dividers === undefined) {
    const ownedThreads = new Set(
      projection.providerThreads
        .filter(
          (provider) =>
            provider.appThreadId === projection.thread.id ||
            provider.id === projection.thread.activeProviderThreadId,
        )
        .map((provider) => provider.id),
    );
    dividers = deriveContextUsageDividers(
      turns.filter((turn) => ownedThreads.has(turn.providerThreadId)),
    );
    cache.set(projection, dividers);
  }
  return dividers;
}

export function useContextDividers(ref: ScopedThreadRef | null) {
  return useAtomValue(
    ref === null ? emptyThread : environmentThreadDetails.quietThreadAtom(ref),
    selectDividers,
  );
}
