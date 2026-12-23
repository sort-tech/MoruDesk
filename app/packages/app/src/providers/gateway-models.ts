// MoruDesk: a gateway can serve the same models for several sites under two-letter prefixes (gb-sonnet, sy-sonnet).
// The prefix means nothing to the people picking a model, so it stays in the ID and leaves the name.
const SITE_PREFIX = /^(?!yi[-_. ])[a-z]{2}[-_. ]+(?=\S)/i

/** Display names by model ID. Models that would end up with the same name keep their prefixes, to stay apart. */
export function gatewayModelNames(models: readonly { id: string; name: string }[]): ReadonlyMap<string, string> {
  const short = (name: string) => name.replace(SITE_PREFIX, "")
  const groups = Map.groupBy(models, (model) => short(model.name).toLowerCase())

  return new Map(
    models.map((model) => {
      const name = short(model.name)

      return [model.id, (groups.get(name.toLowerCase())?.length ?? 0) > 1 ? model.name : name]
    }),
  )
}

export function isGatewayProvider(providerID: string) {
  return /litellm/i.test(providerID)
}
