export * as FileWrite from "./file-write.js"

import { makeLocationNode } from "@opencode/util/effect/app-node"
import type { FileDiff } from "@opencode/schema/file-diff"
import { Bom } from "@opencode/util/bom"
import { Context, Effect, Layer, Schema } from "effect"
import { Environment } from "./environment/index.js"
import type { Files } from "./environment/index.js"
import { FileAccess } from "./file-access.js"
import { FileMutation } from "./file-mutation.js"
import { FileSeen } from "./file-seen.js"
import { Formatter } from "./formatter.js"
import { Permission } from "./permission.js"
import type { SessionErrors } from "./session/error.js"
import { fileDiff } from "./tool/plugin/file-diff.js"

export interface WriteInput {
  readonly path: string
  readonly content: string
}

type Before = Effect.Success<ReturnType<Files["read"]>>

export interface Written extends FileMutation.TextWriteResult {
  /** The file text after a formatter ran on it. */
  readonly formatted?: string
}

/** MoruDesk: a whole-file write that would replace content its session has not seen. */
export class UnseenError extends Schema.TaggedError<UnseenError>()("FileWrite.UnseenError", {
  resource: Schema.String,
  reason: Schema.Literals(["changed", "unread"]),
}) {
  override get message() {
    return this.reason === "changed"
      ? `${this.resource} was not saved: the file changed after you last read it, so another session or the user edited it. Read it again, then use edit to add only your change and keep theirs.`
      : `${this.resource} was not saved: the file already exists and you have not read it. Read it first. If it holds other work, leave it and save yours under another name. If it is the file you were asked to change, use edit for a part of it or write again to replace all of it.`
  }
}

export interface Interface {
  /** Resolve a file to write and obtain external-directory approval. */
  readonly target: (
    file: string,
    context: FileAccess.Invocation,
  ) => Effect.Effect<FileAccess.Target, Environment.Failed | Permission.Error | SessionErrors.NotFoundError>
  /** Request edit approval for a resolved target, showing the change when it is known. */
  readonly authorize: (
    target: FileAccess.Target,
    context: FileAccess.Invocation,
    preview?: FileDiff.Info,
  ) => Effect.Effect<void, Permission.Error | SessionErrors.NotFoundError>
  /** Write approved text over the file as it was read (`before`), keeping an existing UTF-8 BOM, then format it. */
  readonly commit: (
    target: FileAccess.Target,
    content: string,
    context: FileAccess.Invocation,
    before: Before | undefined,
  ) => Effect.Effect<Written, Environment.NotFound | Environment.WrongKind | Environment.Failed>
  /** Resolve, approve, write and format a whole file. Refuses to replace content the session has not seen. */
  readonly write: (
    input: WriteInput,
    context: FileAccess.Invocation,
  ) => Effect.Effect<
    Written,
    | Environment.NotFound
    | Environment.WrongKind
    | Environment.Failed
    | Permission.Error
    | SessionErrors.NotFoundError
    | UnseenError
  >
}

export class Service extends Context.Service<Service, Interface>()("@opencode/FileWrite") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const access = yield* FileAccess.Service
    const fileMutation = yield* FileMutation.Service
    const formatter = yield* Formatter.Service
    const permission = yield* Permission.Service
    const seen = yield* FileSeen.Service

    const target = Effect.fn("FileWrite.target")(function* (file: string, context: FileAccess.Invocation) {
      const target = yield* access.resolve({ path: file, kind: "file" })
      yield* access.authorizeExternal([target], context)
      return target
    })

    const authorize = Effect.fn("FileWrite.authorize")(function* (
      target: FileAccess.Target,
      context: FileAccess.Invocation,
      preview?: FileDiff.Info,
    ) {
      yield* permission.assert({
        action: "edit",
        resources: [target.resource],
        save: [FileAccess.always(target)],
        metadata: preview ? { files: [preview] } : undefined,
        ...Permission.invocation(context),
      })
    })

    const commit = Effect.fn("FileWrite.commit")(function* (
      target: FileAccess.Target,
      content: string,
      context: FileAccess.Invocation,
      before: Before | undefined,
    ) {
      const written = yield* fileMutation.writeTextPreservingBom({ target, content })
      const formatted = (yield* formatter.file(target))
        ? yield* FileMutation.syncTextBom(target.environment.files, target.absolute, written.bom)
        : undefined
      // An edit also applies to a file its session last saw in an older version, and the rest of it is still unseen then.
      if (!before || (yield* seen.status(context.sessionID, target, before)) === "current")
        yield* seen.remember(
          context.sessionID,
          target,
          FileSeen.digest(new TextEncoder().encode(Bom.join(formatted ?? Bom.split(content).text, written.bom))),
        )
      return (formatted === undefined ? written : { ...written, formatted }) satisfies Written
    })

    const write = Effect.fn("FileWrite.write")(function* (input: WriteInput, context: FileAccess.Invocation) {
      const resolved = yield* target(input.path, context)
      return yield* Effect.gen(function* () {
        const current = yield* FileMutation.readOptionalText(resolved.environment.files, resolved.absolute)
        const status = current ? yield* seen.status(context.sessionID, resolved, current.file) : "current"
        if (status !== "current") return yield* new UnseenError({ resource: resolved.resource, reason: status })
        yield* authorize(
          resolved,
          context,
          fileDiff(
            resolved.resource,
            current?.text ?? "",
            Bom.split(input.content).text,
            current ? "modified" : "added",
          ),
        )
        return yield* commit(resolved, input.content, context, current?.file)
      }).pipe(fileMutation.withLock([resolved]))
    })

    return Service.of({ target, authorize, commit, write })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [FileAccess.node, FileMutation.node, FileSeen.node, Formatter.node, Permission.node],
})
