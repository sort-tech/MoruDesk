import { expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import type { BrowserControlStatus, Platform } from "@/runtime/platform/platform"
import { asksForBrowserControl, browserControlRequest } from "./intent"
import { browserControlView, createBrowserControl, createBrowserControlOffer } from "./status"

test.each([
  "브라우저 제어해줘",
  "크롬을 제어해서 주문서 입력해줘",
  "내 크롬에서 네이버 메일 열어줘",
  "크롬으로 사내 게시판 사이트를 열어 정리해줘",
  "엣지에서 로그인하고 이번 달 내역 조회해줘",
  "Edge에서 이 양식 좀 채워줘",
  "브라우저 탭에서 저장 버튼을 눌러줘",
  "내 크롬에서 example.com 열어서 정리해줘",
  "크롬으로 www.naver.com 들어가서 메일 읽어줘",
  "내 크롬에서 http://127.0.0.1:8765/form 열어줘",
  "크롬으로 네이버 메일 읽어줘",
  "엣지로 메일 확인해줘",
  "크롬 열어줘",
  "크롬 브라우저에서 결재 문서 조회해줘",
  "Can you control my browser?",
  "Read example.com in my Chrome",
  "Open the report page in my Chrome",
  "Fill this form using my browser",
])("wants the person's browser: %s", (text) => expect(asksForBrowserControl(text)).toBe(true))

test.each([
  "엑셀에서 월별 합계를 구해줘",
  "크롬 도금 두께를 표로 정리해줘",
  "크롬에서 글자가 깨지는데 고쳐줘",
  "크롬이 뭐야?",
  "크롬 이야기는 그만. 엑셀 파일을 열어줘",
  "크롬에서 글자가 깨져. 표를 다시 정리해줘",
  "브라우저에서 로그인 버튼 클릭하는 코드를 만들어줘",
  "크롬 자동화 스크립트 짜줘",
  "브라우저 호환성 표를 만들어줘",
  "로그인 화면을 만들어줘",
  "knowledge base에서 찾아줘",
  "Make a login page for the browser version",
])("does not: %s", (text) => expect(asksForBrowserControl(text)).toBe(false))

test("only the last request counts, or the answer that offers the setup", () => {
  const asked = { id: "1", type: "user", text: "내 크롬에서 메일 열어줘" }
  const other = { id: "2", type: "user", text: "메일 확인해줘" }
  const answer = (text: string) => ({ id: "3", type: "assistant", content: [{ type: "text", text }] })

  expect(browserControlRequest([])).toBeUndefined()
  expect(browserControlRequest([asked])).toBe("1")
  expect(browserControlRequest([asked, other])).toBeUndefined()
  expect(browserControlRequest([other, answer("브라우저 제어를 설치하면 할 수 있습니다.")])).toBe("2")
  expect(browserControlRequest([other, answer("메일이 없습니다.")])).toBeUndefined()
})

test("nothing shows without the setup script, and a ready PC has no button", () => {
  const status = { available: true, state: "off", running: false, online: true } as const
  expect(browserControlView(undefined)).toBeUndefined()
  expect(browserControlView({ ...status, available: false })).toBeUndefined()
  expect(browserControlView(status)).toBe("off")
  expect(browserControlView({ ...status, state: "extension" })).toBe("extension")
  expect(browserControlView({ ...status, state: "ready", online: false })).toBe("ready")
  expect(browserControlView({ ...status, online: false })).toBe("offline")
  expect(browserControlView({ ...status, running: true })).toBe("installing")
  expect(browserControlView({ ...status, running: true, state: "extension" })).toBe("adding")
  expect(browserControlView({ ...status, running: true, state: "ready" })).toBe("installing")
  expect(browserControlView({ ...status, error: "x" })).toBe("failed")
})

type Messages = Parameters<typeof browserControlRequest>[0]

// Runs `use` on a PC whose status the test changes.
function mount<A>(use: (control: NonNullable<Platform["browserControl"]>) => A) {
  const status: BrowserControlStatus = { available: true, state: "off", running: false, online: true }
  const pc = { calls: 0, installs: 0, status }

  const { control, dispose } = createRoot((dispose) => ({
    dispose,
    control: use({
      status: async () => {
        pc.calls++

        return pc.status
      },
      install: async () => {
        pc.installs++
        pc.status = { ...pc.status, running: true }
      },
    }),
  }))

  const change = async (next: Partial<BrowserControlStatus>) => {
    pc.status = { ...pc.status, ...next }
    window.dispatchEvent(new Event("focus"))
    await settle()
  }

  return { pc, control, change, dispose }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

test("the button leads from off to ready, then goes away", async () => {
  const { pc, control, change, dispose } = mount((pc) => createBrowserControl(pc, () => true))
  await settle()
  expect(control.action()).toBe("install")
  control.install()
  await settle()
  expect(pc.installs).toBe(1)
  expect(control.view()).toBe("installing")
  expect(control.action()).toBeUndefined()
  await change({ running: false, state: "extension" })
  expect(control.action()).toBe("connect")
  await change({ error: "no page" })
  expect([control.action(), control.detail()]).toEqual(["connect", "no page"])
  await change({ state: "ready", error: undefined })
  expect([control.view(), control.action()]).toEqual(["ready", undefined])
  dispose()
})

test("the chat offers it for a request that needs the browser, then says to send that again", async () => {
  const asked = { id: "2", type: "user", text: "내 크롬에서 메일 열어줘" }
  const [messages, setMessages] = createSignal<Messages>([{ id: "1", type: "user", text: "엑셀 정리해줘" }])
  const { pc, control, change, dispose } = mount((pc) => createBrowserControlOffer(pc, messages))
  await settle()
  expect([pc.calls, control.view()]).toEqual([0, undefined])
  setMessages((list) => [...list, asked])
  await settle()
  expect(control.view()).toBe("off")
  await change({ state: "ready" })
  expect(control.view()).toBe("ready")
  setMessages((list) => [...list, { ...asked, id: "3" }])
  await settle()
  expect(control.view()).toBeUndefined()
  dispose()
})

test("closing the offer hides it for that request only", async () => {
  const asked = { id: "1", type: "user", text: "내 크롬에서 메일 열어줘" }
  const [messages, setMessages] = createSignal<Messages>([asked])
  const { control, dispose } = mount((pc) => createBrowserControlOffer(pc, messages))
  await settle()
  control.close()
  expect(control.view()).toBeUndefined()
  setMessages((list) => [...list, { ...asked, id: "2" }])
  await settle()
  expect(control.view()).toBe("off")
  dispose()
})
