/**
 * Reads the first lines of the text the server sends to an agent for a numbered async question:
 *
 *     [Answer · Q-07 · Header · id question-id · series "Title" 2/5]
 *     Chosen: Label (value: value)
 *
 * The compact row in every client is this stored text, collapsed.
 */
export interface ParsedAnswerMessage {
  readonly questionNumber: string;
  readonly header: string;
  readonly chosen: string;
  readonly supersededBy?: string;
}

const HEADER_LINE = /^\[Answer · (Q-\d{2}) · (.*?) · id [^\n]*?(?: · superseded by (Q-\d{2}))?\]$/;

export function parseAnswerMessage(text: string): ParsedAnswerMessage | null {
  const [first = "", ...rest] = text.split("\n");
  const header = HEADER_LINE.exec(first);
  if (header === null) return null;
  const chosenLine = rest.find((line) => line.startsWith("Chosen: "));
  const chosen = (chosenLine?.slice("Chosen: ".length) ?? "").replace(/ \(value: [^)]*\)/g, "");
  return {
    questionNumber: header[1]!,
    header: header[2]!,
    chosen,
    ...(header[3] === undefined ? {} : { supersededBy: header[3] }),
  };
}

/** `Header → Chosen answer`: the compact row's text after its number pill. */
export function compactAnswerBody(parsed: ParsedAnswerMessage): string {
  return `${parsed.header} → ${parsed.chosen}`;
}

/** `Q-07 · Header → Chosen answer`, as the compact row reads as one string. */
export function compactAnswerLabel(parsed: ParsedAnswerMessage): string {
  return `${parsed.questionNumber} · ${compactAnswerBody(parsed)}`;
}
