// MoruDesk: a permission request is a question in the conversation, so the user can answer it by typing. Only a message
// that says nothing but yes approves; anything unclear declines the request and is sent as the user's next message.
import type { PermissionDecision } from "./permission-machine"

export type PermissionAnswer = {
  readonly decision: PermissionDecision
  /** The message says more than no: what to do instead. */
  readonly instead?: true
}

const POLITE = "(?:요|용|욤|주세요|줘요|줘|주십시오|드려요|드립니다)?"

const YES = [
  `(?:승인|허용|허락|동의|진행|실행|계속|오케이|오키)(?:(?:해도|하셔도)(?:돼|되|됩니다|좋아|좋습니다|괜찮아)요?|(?:해|하세|할게|할께|하자|합니다|함|하십시오|하시죠)?${POLITE})`,
  `(?:이렇게|그렇게|이대로|그대로)?(?:해도(?:돼|되|됩니다|좋아|좋습니다|괜찮아|괜찮습니다)요?|해${POLITE}|하세요|하십시오|하자|합시다)`,
  "네네?|넵|넹|넷|예|응응?|엉|옙|ㅇㅇ|ㅇㅋ|ㅇㅋㅇㅋ|ㄱㄱ|콜",
  // Not "괜찮아요" on its own: it also says "no, thank you".
  "좋(?:아요?|습니다|네요?)|그래요?|그러세요|됩니다|맞아요?|맞습니다",
  "yes|yep|yeah|y|ok|okay|sure|approved?|allow(?:ed)?|accept|goahead|proceed|continue|doit|please",
]

const ALWAYS = `(?:항상|언제나)(?:승인|허용|허락)(?:해|하세|할게|합니다|함)?${POLITE}|(?:always(?:allow|approve)|(?:allow|approve)always)`

const NOT = "지(?:마|말)(?:요|라|세요|십시오|아|아요|아줘|아줘요|아주세요|자|죠)?"

const NO = [
  // "하지 마", "지우지 마세요", "승인하지 마": whatever the verb.
  `(?:그거|그건|이거|이건|그렇게|이렇게|절대)?[가-힣]{1,6}${NOT}`,
  "안(?:돼|되|됩니다|해|할래|함)요?|(?:승인|허용|허락|실행|진행)안(?:해|함|할래|할게|합니다)요?",
  "아니(?:요|오|야|다)?|아뇨|노노?|ㄴㄴ|싫어요?|싫습니다",
  `(?:취소|중지|중단|거부|거절|그만)(?:해|하세|할게|합니다|함|하자|둬|두세)?${POLITE}|멈춰${POLITE}|멈추세요|관둬요?|스톱`,
  "no|nope|n|deny|denied|reject|cancel|stop|abort|don'?t|donot|dont",
]

/** "취소하지 마", "멈추지 마": keeps the work going rather than cancelling it, so it is not a plain no. */
const NO_TO_STOPPING = /(?:취소|중지|중단|멈추|그만|거부|거절)(?:하|두)?지(?:마|말)/

const whole = (words: readonly string[]) => new RegExp(`^(?:${words.map((word) => `(?:${word})`).join("|")})+$`)
const YES_ONLY = whole(YES)
const ALWAYS_ONLY = whole([ALWAYS])
const NO_ONLY = whole(NO)

/** What a typed message says about the request on screen. Undefined when it says nothing. */
export function readPermissionAnswer(message: string): PermissionAnswer | undefined {
  const text = message.normalize("NFC").trim()

  if (!text) return
  const words = text
    .toLowerCase()
    .replace(/[\s.,!~^·…'"“”‘’)(\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]+/gu, "")

  // "승인?" asks something; it is not a yes. A long run of words is a message, and skips the patterns' backtracking.
  if (words && words.length <= 24 && !/[?？]/.test(words)) {
    if (NO_ONLY.test(words) && !NO_TO_STOPPING.test(words)) return { decision: "reject" }

    if (ALWAYS_ONLY.test(words)) return { decision: "always" }

    if (YES_ONLY.test(words)) return { decision: "once" }
  }

  return { decision: "reject", instead: true }
}
