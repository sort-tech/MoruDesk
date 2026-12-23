export * as SubagentUser from "./subagent-user.js"

// MoruDesk: what the user tells a subagent directly also reaches the session that started it, as the user's own message.
// Inside a report the parent may take it for something the subagent claims, and undo it.
import { Automation } from "@opencode/schema/automation"
import { Effect } from "effect"
import { CodeModeAgents } from "../codemode/agents.js"
import type { SessionInbox } from "./inbox.js"
import { SessionMessage } from "./message.js"
import type { SessionSchema } from "./schema.js"

/** `metadata.source` of the parent's copy of what the user told a subagent. */
export const SOURCE = "subagent-user"

/** `metadata.source` of a prompt the parent's model sent to its subagent. */
export const PARENT = "parent"

export const STOPPED = "The user stopped this subagent. Do not start it again unless the user asks."

/** Whether the user typed this prompt in the subagent's own session. */
export const isDirect = (metadata: Readonly<Record<string, unknown>> | undefined) => metadata?.direct === true

/** Whether this session reports to its parent: a script's agent() child and an automation run's child do not. */
export const reports = (session: SessionSchema.Info) =>
  session.parentID !== undefined &&
  !Automation.isRunSession(session.id) &&
  CodeModeAgents.sessionMarker(session.id, session.metadata) === undefined

/** The parent's copy. It is not to wake the parent: the subagent's report does that when it should. */
export const relay = Effect.fn("SubagentUser.relay")(function* (
  inbox: Pick<SessionInbox.Interface, "admit">,
  child: SessionSchema.Info,
  input: {
    readonly text: string
    readonly files?: ReadonlyArray<string>
    readonly promptID?: SessionMessage.ID
    readonly declined?: string
  },
) {
  if (!child.parentID) return
  const title = child.title ?? "Subagent"
  yield* inbox
    .admit({
      id: SessionMessage.ID.create(),
      sessionID: child.parentID,
      item: {
        type: "user",
        delivery: "steer",
        payload: {
          text: [
            input.declined
              ? `[I declined a request of the subagent "${title}" (${input.declined}) and told it this]`
              : `[I told the subagent "${title}" this directly]`,
            input.text,
            ...(input.files?.length ? [`(Attached: ${input.files.join(", ")})`] : []),
            "[The subagent already has this message. Do not pass it on again.]",
          ].join("\n"),
          metadata: {
            source: SOURCE,
            childID: child.id,
            title,
            text: input.text,
            ...(input.promptID ? { promptID: input.promptID } : {}),
          },
        },
      },
    })
    // The subagent has the message either way.
    .pipe(Effect.ignoreCause({ log: "Warn", message: "Failed to tell the parent what the user told a subagent" }))
})

/** Takes the parent's copy back while the parent has not read it, for a prompt the user cancelled. */
export const withdraw = Effect.fn("SubagentUser.withdraw")(function* (
  inbox: Pick<SessionInbox.Interface, "list" | "cancel">,
  parentID: SessionSchema.ID,
  promptID: SessionMessage.ID,
) {
  const copy = (yield* inbox.list(parentID)).find(
    (item) =>
      item.type === "user" && item.payload.metadata?.source === SOURCE && item.payload.metadata.promptID === promptID,
  )
  if (copy) yield* inbox.cancel({ sessionID: parentID, id: copy.id }).pipe(Effect.ignore)
})
