// browse 첫 화면(onboarding)이 하던 짝짓기만 한다: 확장 배경과 연결해 상태를 받고, 짝이 없으면 주소의 코드를 넘긴다.
// 메시지 이름과 모양은 browse 0.5.1 의 onboarding·background 와 같다. browse 를 올릴 때 함께 확인한다.
const hash = new URLSearchParams(location.hash.slice(1))
let code = /^[0-9A-Za-z-]{8,9}$/.test(hash.get("code") ?? "") ? hash.get("code") : undefined
const port = Number(hash.get("port")) || undefined
if (location.hash) history.replaceState(null, "", location.pathname)

const show = (id) => {
  for (const section of ["wait", "done", "fail"]) document.getElementById(section).hidden = section !== id
}

let finished = false
const timer = setTimeout(() => finished || show("fail"), 30000)

function connect() {
  const status = chrome.runtime.connect({ name: "opencode-browser.status" })
  status.onMessage.addListener((message) => {
    if (message?.type === "pairing.link.result" && !message.ok) show("fail")
    if (message?.type !== "agents" || !message.state) return
    const state = message.state.status
    if (state === "connected") {
      finished = true
      clearTimeout(timer)
      show("done")
      return
    }
    if (code && (state === "unpaired" || state === "untrusted")) {
      status.postMessage({ type: "pairing.link", code, ...(port ? { port } : {}) })
      code = undefined
    }
  })
  status.onDisconnect.addListener(() => {
    void chrome.runtime.lastError
    if (!finished) setTimeout(connect, 300)
  })
}
connect()

document.getElementById("close").addEventListener("click", async () => {
  const tab = await chrome.tabs.getCurrent()
  if (tab?.id !== undefined) chrome.tabs.remove(tab.id)
  else window.close()
})
