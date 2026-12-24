import { Option, Schema } from "effect"
import type { SessionMessageUser } from "@opencode/client/promise"

// MoruDesk: `metadata` the server writes (core/src/session/subagent-user.ts). `text` is what was said, without the
// lines added for the model.
const decodeSender = Schema.decodeUnknownOption(
  Schema.Union([
    Schema.Struct({ source: Schema.Literal("parent"), text: Schema.String }),
    Schema.Struct({ source: Schema.Literal("subagent-user"), title: Schema.String, text: Schema.String }),
  ]),
)

/** A user message that nobody typed in this session: the parent's instruction, or what the user told a subagent. */
export function readMessageSender(metadata: SessionMessageUser["metadata"]) {
  return Option.getOrUndefined(decodeSender(metadata))
}
