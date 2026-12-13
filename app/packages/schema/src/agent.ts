export * as Agent from "./agent.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { optional } from "./schema.js"
import { Model } from "./model.js"
import { Permission } from "./permission.js"
import { Provider } from "./provider.js"
import { PositiveInt, statics } from "./schema.js"

const Updated = ephemeral({ type: "agent.updated", schema: {} })

export const ID = Schema.String.pipe(Schema.brand("Agent.ID"), Schema.annotate({ identifier: "Agent.ID" }))
export type ID = typeof ID.Type

export const Name = Schema.String.pipe(Schema.brand("Agent.Name"))
export type Name = typeof Name.Type

export const Color = Schema.String.annotate({ identifier: "Agent.Color" })
export type Color = typeof Color.Type

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  id: ID,
  name: Name,
  model: Model.Ref.pipe(optional),
  request: Provider.Request,
  system: Schema.String.pipe(optional),
  /**
   * Added to the default prompt while the agent is selected, without replacing it like `system`. A string is
   * introduced as this agent's instructions, and core tells the model when they stop applying. `{ selected, unselected }`
   * sends both texts exactly as written: `selected` while the agent is selected, `unselected` once when the session
   * switches away.
   */
  instructions: Schema.Union([Schema.String, Schema.Struct({ selected: Schema.String, unselected: Schema.String })]).pipe(
    optional,
  ),
  description: Schema.String.pipe(optional),
  mode: Schema.Literals(["subagent", "primary", "all"]),
  hidden: Schema.Boolean,
  color: Color.pipe(optional),
  steps: PositiveInt.pipe(optional),
  permissions: Permission.Ruleset,
})
  .annotate({ identifier: "Agent.Info" })
  .pipe(
    statics(() => ({
      default: (id: ID) =>
        ({
          id,
          name: Name.make(id),
          request: { settings: {}, headers: {}, body: {} },
          mode: "primary",
          hidden: false,
          permissions: [
            { action: "*", resource: "*", effect: "allow" },
            // MoruDesk: the approval modes promise a question before these. The server has to ask, and the app answers
            // for the user what the chosen mode runs on its own (app/src/session/requests/multicode-mode.ts).
            { action: "edit", resource: "*", effect: "ask" },
            { action: "shell", resource: "*", effect: "ask" },
            { action: "external_directory", resource: "*", effect: "ask" },
            // Browser control (`browse`, install-browser.ps1) works with the user's own logins, so clicking, typing,
            // submitting and running scripts ask like a command does. Only what looks is listed here: a tool that a
            // newer browse adds asks until it is known to be one of these.
            { action: "browse_*", resource: "*", effect: "ask" },
            ...["status", "tabs", "navigate", "snapshot", "scroll", "hover", "wait_for", "handoff"].map((tool) => ({
              action: `browse_${tool}`,
              resource: "*",
              effect: "allow" as const,
            })),
            { action: "read", resource: "*.env", effect: "ask" },
            { action: "read", resource: "*.env.*", effect: "ask" },
            { action: "read", resource: "*.env.example", effect: "allow" },
          ],
        }) satisfies Info,
    })),
  )

export const Event = {
  Updated,
  Definitions: inventory(Updated),
}
