export * as Memory from "./memory.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

// MoruDesk: what the user asked the assistant to remember, and the instructions it gets, for Settings.

/** One remembered line. `detail` is longer text the model reads only when it needs it. */
export const Entry = Schema.Struct({
  text: Schema.String,
  detail: Schema.String.pipe(optional),
}).annotate({ identifier: "Memory.Entry" })
export interface Entry extends Schema.Schema.Type<typeof Entry> {}

/** The memories of one folder, or of every conversation when `directory` is null. */
export const Group = Schema.Struct({
  directory: Schema.NullOr(Schema.String),
  path: Schema.String,
  entries: Schema.Array(Entry),
}).annotate({ identifier: "Memory.Group" })
export interface Group extends Schema.Schema.Type<typeof Group> {}

export const File = Schema.Struct({
  path: Schema.String,
  content: Schema.String,
}).annotate({ identifier: "Memory.File" })
export interface File extends Schema.Schema.Type<typeof File> {}

export const Info = Schema.Struct({
  enabled: Schema.Boolean,
  /** Whether the assistant also remembers things without being asked. Says nothing while memory is off. */
  auto: Schema.Boolean,
  /** The app's own instructions, or null where the app does not manage them. */
  base: Schema.NullOr(File),
  /** The user's instructions for every conversation; empty content when there are none. */
  instructions: File,
  groups: Schema.Array(Group),
}).annotate({ identifier: "Memory.Info" })
export interface Info extends Schema.Schema.Type<typeof Info> {}

/** Adds `to` with its `detail`, removes `from`, or, with both, changes one line. */
export const Change = Schema.Struct({
  directory: Schema.NullOr(Schema.String),
  from: Schema.String.pipe(optional),
  to: Schema.String.pipe(optional),
  detail: Schema.String.pipe(optional),
}).annotate({ identifier: "Memory.Change" })
export interface Change extends Schema.Schema.Type<typeof Change> {}

/** `previous` is the content the edit started from, so a change made meanwhile is not lost. */
export const InstructionsUpdate = Schema.Struct({
  previous: Schema.String,
  content: Schema.String,
}).annotate({ identifier: "Memory.InstructionsUpdate" })
export interface InstructionsUpdate extends Schema.Schema.Type<typeof InstructionsUpdate> {}
