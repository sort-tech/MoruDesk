// MoruDesk: tells when someone wants the AI to work in their own Chrome or Edge, so the chat can offer to set that up.
// A wrong guess only shows a notice that can be closed, and only while browser control is not set up.

const BROWSER = String.raw`(?:크롬|엣지|브라우저|\bchrome|\bedge)\s*(?:브라우저)?\s*(?:창|탭)?`

// Up to the end of the sentence. A dot inside an address (example.com) does not end it.
const REST = String.raw`(?:[^.!?\n]|[.!?](?=\S)){0,120}?`

// Things done in a browser, so "크롬에서 글자가 깨지는데 고쳐줘" (about a page someone is making) does not count.
const DONE =
  "열어|열고|들어가|접속|로그인|클릭|눌러|누르|입력|채워|검색|조회|확인|읽어|읽고|보여|봐\\s*(?:줘|주)|제출|신청|예약|예매|내려\\s*받|다운|작성|정리|요약|가져와|찾아|등록|올려|보내|답장"

const WANTED = [
  /(브라우저|크롬|엣지|\bchrome\b|\bedge\b)(을|를)?\s*(제어|조작|컨트롤|자동화)/i,
  /(control|automate|drive|operate)\s+(my|the|a)?\s*(web\s+)?(browser|chrome|edge)\b/i,
  /\b(browser|chrome|edge)\s+(control|automation)\b/i,
  // "크롬 열어줘"
  new RegExp(String.raw`${BROWSER}\s*(?:을|를|좀)?\s*(?:열어|열고|켜|실행)`, "i"),
  // "크롬에서 example.com 열어서 정리해줘"
  new RegExp(String.raw`${BROWSER}\s*(?:에서|에|으로|로|을|를)[\s,]${REST}(?:${DONE})`, "i"),
  new RegExp(
    String.raw`\b(?:open|go to|visit|log ?in|sign ?in|click|fill|search|read|check|submit|book|download|type|use)\b${REST}\bmy\s+(?:own\s+)?(?:chrome|edge|(?:web\s+)?browser)\b`,
    "i",
  ),
]

// "브라우저에서 버튼을 클릭하는 코드를 만들어줘": code about a browser, not work in one.
const CODE =
  /(코드|스크립트|함수|프로그램|매크로|html|css|javascript|자바스크립트)\S{0,3}\s*(?:좀\s*)?(만들|짜|작성|고쳐|수정)/i

export function asksForBrowserControl(text: string) {
  return !CODE.test(text) && WANTED.some((pattern) => pattern.test(text))
}

/** The AI's own answer that the setup is missing, as config/AGENTS.md tells it to say. */
export function offersBrowserControl(text: string) {
  return (/브라우저 제어/.test(text) && /설치/.test(text)) || (/browser control/i.test(text) && /install/i.test(text))
}

type Message = { id: string; type: string; text?: string; content?: readonly { type: string; text?: string }[] }

/** The last request, if it or the answer to it calls for browser control. */
export function browserControlRequest(messages: readonly Message[]) {
  const index = messages.findLastIndex((message) => message.type === "user")
  const request = messages[index]

  if (!request) return

  if (asksForBrowserControl(request.text ?? "")) return request.id

  const offered = messages
    .slice(index + 1)
    .some(
      (message) =>
        message.type === "assistant" &&
        message.content?.some((part) => part.type === "text" && offersBrowserControl(part.text ?? "")),
    )

  return offered ? request.id : undefined
}
