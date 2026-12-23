import { Memory } from "@opencode/schema/memory"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ConflictError } from "../errors.js"

export const MemoryGroup = HttpApiGroup.make("server.memory")
  .add(
    HttpApiEndpoint.get("memory.get", "/api/experimental/memory", {
      success: Memory.Info,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.memory.get",
        summary: "Get instructions and memories",
        description: "Return the global instructions and everything the user asked to be remembered.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("memory.change", "/api/experimental/memory", {
      payload: Memory.Change,
      success: HttpApiSchema.NoContent,
      error: ConflictError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.memory.change",
        summary: "Change a memory",
        description: "Add, change or remove one memory. Fails with a conflict when the memory to change is gone.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.put("memory.instructions", "/api/experimental/memory/instructions", {
      payload: Memory.InstructionsUpdate,
      success: HttpApiSchema.NoContent,
      error: ConflictError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.memory.instructions",
        summary: "Update the user's instructions",
        description:
          "Replace the global AGENTS.md, or remove it when the content is blank. Fails with a conflict when the file no longer has the previous content.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "memory", description: "Global instructions and memories." }))
