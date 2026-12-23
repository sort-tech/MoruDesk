import type { IconName } from "./types"

// MoruDesk: the company gateway serves models from many makers under one provider, so a model's logo comes from its
// name. Order matters: a name that carries two families belongs to the first one here (nemotron over the llama it is
// built on, deepseek over the qwen it was distilled into).
const MAKERS: readonly (readonly [RegExp, IconName])[] = [
  [/claude|sonnet|opus|haiku|fable/, "anthropic"],
  [/nemotron/, "nvidia"],
  [/deepseek/, "deepseek"],
  [/gpt|codex|(?<![a-z0-9])o[134](?![a-z0-9])/, "openai"],
  [/gemini|gemma/, "google"],
  [/qwen|qwq|qvq/, "alibaba"],
  [/mistral|mixtral|ministral|magistral|codestral|devstral|pixtral/, "mistral"],
  [/kimi|moonshot/, "moonshotai"],
  [/glm|zhipu/, "zhipuai"],
  [/minimax/, "minimax"],
  [/grok/, "xai"],
  [/command-(?:r|a)(?![a-z])|cohere|(?<![a-z])aya(?![a-z])/, "cohere"],
  [/solar/, "upstage"],
  [/hunyuan/, "tencent"],
  [/mimo/, "xiaomi"],
  [/llama(?!\.?cpp)/, "meta"],
]

/** The logo of the company that made a model, read from its ID or name; undefined when the name says nothing. */
export function modelMakerIconID(...names: (string | undefined)[]): IconName | undefined {
  const text = names.filter(Boolean).join(" ").toLowerCase()

  return MAKERS.find(([pattern]) => pattern.test(text))?.[1]
}
