import { Agent } from "@opencode/schema/agent"
import { VideoID } from "@opencode/schema/generate"
import { Tool } from "@opencode/schema/tool"
import { Schema } from "effect"
import { Environment } from "../environment/index.js"
import { SessionMessage } from "../session/message.js"
import { SessionSchema } from "../session/schema.js"

const driver = {
  /** MoruDesk: the user asked the subagent that owns this work for it, so its result asks nothing of the parent. */
  byUser: Schema.optionalKey(Schema.Boolean),
}

const Shell = Schema.Struct({
  ...driver,
  kind: Schema.Literal("shell"),
  sessionID: SessionSchema.ID,
  shellID: Schema.String,
  command: Schema.String,
})
const Image = Schema.Struct({
  ...driver,
  kind: Schema.Literal("image"),
  sessionID: SessionSchema.ID,
  path: Schema.String,
  model: Schema.String,
})
const Video = Schema.Struct({
  ...driver,
  kind: Schema.Literal("video"),
  sessionID: SessionSchema.ID,
  path: Schema.String,
})
const subagent = {
  kind: Schema.Literal("subagent"),
  childSessionID: SessionSchema.ID,
  agent: Schema.String,
  description: Schema.String,
}

const CodeMode = Schema.Struct({
  ...driver,
  kind: Schema.Literal("codemode"),
  sessionID: SessionSchema.ID,
  jobID: Schema.String,
})
export const OutstandingItem = Schema.Union([
  Shell,
  Image,
  Video,
  CodeMode,
  Schema.Struct({ ...subagent, sessionID: SessionSchema.ID }),
])
export type OutstandingItem = typeof OutstandingItem.Type

export const RecoverySchema = Schema.Union([
  CodeMode,
  Shell,
  Image,
  Schema.Struct({
    ...Video.fields,
    videoID: VideoID,
    target: Schema.optionalKey(
      Schema.Struct({
        base: Environment.Place,
        cwd: Schema.optionalKey(Environment.Place),
        agent: Schema.optionalKey(Agent.ID),
        messageID: SessionMessage.ID,
        callID: Tool.CallID,
        authorizedExternal: Schema.Array(Schema.String),
      }),
    ),
  }),
  Schema.Struct({
    ...driver,
    ...subagent,
    parentSessionID: SessionSchema.ID,
    outstanding: Schema.optionalKey(Schema.Array(OutstandingItem)),
    /** MoruDesk: the report waits for the parent's next turn instead of waking it. */
    quiet: Schema.optionalKey(Schema.Boolean),
  }),
])

export type Recovery = typeof RecoverySchema.Type
