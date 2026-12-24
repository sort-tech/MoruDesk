export * as SubagentUser from "./subagent-user.js"

// MoruDesk: what the user tells a subagent directly also reaches every session above it, as the user's own message.
// Inside a report the parent may take it for something the subagent claims, and undo it.
import { Automation } from "@opencode/schema/automation"
import { Effect } from "effect"
import { CodeModeAgents } from "../codemode/agents.js"
import type { SessionInbox } from "./inbox.js"
import { SessionMessage } from "./message.js"
import type { SessionSchema } from "./schema.js"
import type { SessionStore } from "./store.js"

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

/**
 * Whether a pending item is for reading along only, so that a session the user stopped stays stopped: the copy of what
 * the user told a subagent, and the report that answers it. For a subagent, whose own subagents stop with it
 * (`stopped`), any report of theirs.
 */
export const idle = (item: SessionInbox.Info, stopped: boolean) => {
  if (item.type === "user") return item.payload.metadata?.source === SOURCE
  if (item.type !== "synthetic" || item.payload.metadata?.source !== "subagent") return false
  return stopped || item.payload.metadata.quiet === true
}

/** The sessions above a subagent, nearest first, with the subagent's name as each knows it: "Survey › Busan". */
const above = Effect.fnUntraced(function* (store: Pick<SessionStore.Interface, "get">, child: SessionSchema.Info) {
  const sessions: { readonly id: SessionSchema.ID; readonly title: string }[] = []
  let current: SessionSchema.Info | undefined = child
  while (current?.parentID && reports(current) && !sessions.some((item) => item.id === current?.parentID)) {
    const title: string = current.title ?? "Subagent"
    const below = sessions.at(-1)?.title
    sessions.push({ id: current.parentID, title: below ? `${title} › ${below}` : title })
    current = yield* store.get(current.parentID)
  }
  return sessions
})

/** The copies. They are not to wake anyone: the subagent's report does that when it should. */
export const relay = Effect.fn("SubagentUser.relay")(function* (
  inbox: Pick<SessionInbox.Interface, "admit">,
  store: Pick<SessionStore.Interface, "get">,
  child: SessionSchema.Info,
  input: {
    readonly text: string
    readonly files?: ReadonlyArray<string>
    readonly promptID?: SessionMessage.ID
    readonly declined?: string
  },
) {
  yield* Effect.forEach(
    yield* above(store, child),
    ({ id, title }) =>
      inbox
        .admit({
          id: SessionMessage.ID.create(),
          sessionID: id,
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
                "[That was for the subagent, not for you. It has the message and does the work, and its result comes here as a <background-result>. Do not do it yourself or pass it on.]",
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
        .pipe(Effect.ignoreCause({ log: "Warn", message: "Failed to tell the parent what the user told a subagent" })),
    { discard: true },
  )
})

/** Takes back the copies that are still unread, for a prompt the user cancelled. */
export const withdraw = Effect.fn("SubagentUser.withdraw")(function* (
  inbox: Pick<SessionInbox.Interface, "list" | "cancel">,
  store: Pick<SessionStore.Interface, "get">,
  child: SessionSchema.Info,
  promptID: SessionMessage.ID,
) {
  for (const { id: sessionID } of yield* above(store, child)) {
    const copy = (yield* inbox.list(sessionID)).find(
      (item) =>
        item.type === "user" && item.payload.metadata?.source === SOURCE && item.payload.metadata.promptID === promptID,
    )
    if (copy) yield* inbox.cancel({ sessionID, id: copy.id }).pipe(Effect.ignore)
  }
})
