import type { SessionUserActions } from "@opencode/session-ui/actions"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettingsDialog } from "@/settings/command"

// Problems the person can fix in Settings > Providers: the gateway's address, its key, or the model list.
const FIXED_IN_SETTINGS: ReadonlySet<string> = new Set(["unreachable", "key", "model"])

/** MoruDesk: says in plain words why the model did not answer, with a button to the settings when those can fix it. */
export function useProblemHelp(): NonNullable<SessionUserActions["explainProblem"]> {
  const language = useLanguage()
  const openSettings = useSettingsDialog("providers")

  return (problem) => ({
    title: language.t(`multicode.problem.${problem}.title`),
    hint: language.t(`multicode.problem.${problem}.hint`),
    action: FIXED_IN_SETTINGS.has(problem)
      ? { label: language.t("multicode.problem.settings"), run: openSettings }
      : undefined,
  })
}
