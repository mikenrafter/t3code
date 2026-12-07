import { type CSSProperties, type ReactNode, useState } from "react";

import { cn } from "~/lib/utils";

export function ProviderIconImage(props: {
  readonly source: string;
  readonly fallback: ReactNode;
  readonly className: string;
  readonly style?: CSSProperties;
}) {
  const [status, setStatus] = useState<"loading" | "loaded" | "failed">("loading");

  return (
    <>
      {status !== "loaded" ? props.fallback : null}
      {status !== "failed" ? (
        <img
          alt=""
          className={cn(
            "object-contain",
            props.className,
            status === "loading" && "invisible absolute inset-0",
          )}
          style={props.style}
          decoding="async"
          referrerPolicy="no-referrer"
          src={props.source}
          onError={() => setStatus("failed")}
          onLoad={() => setStatus("loaded")}
        />
      ) : null}
    </>
  );
}
