# MoruDesk 브라우저 연결 · 개인정보처리방침

[English below](#privacy-policy--morudesk-browser-connector)

시행일: 2026-12-21

"MoruDesk 브라우저 연결"(이하 확장)은 [MoruDesk](https://github.com/sort-tech/MoruDesk) 데스크톱 앱의 AI 가 사용자의 요청에 따라 사용자의 브라우저에서 웹 작업을 하도록 연결하는 확장 프로그램입니다. 오픈소스 [browse](https://github.com/anomalyco/browse)(MIT)를 바탕으로 만들었습니다.

## 처리하는 정보

사용자가 MoruDesk 에 요청한 작업을 하는 동안, AI 가 쓰는 탭에 대해 다음 정보를 다룹니다.

- 페이지의 주소와 제목
- 페이지의 내용(텍스트, 구조, 화면 캡처)
- AI 가 대신 수행한 클릭·입력·스크롤

## 정보가 가는 곳

- 확장은 위 정보를 **이 PC 안에서 실행 중인 MoruDesk 앱(127.0.0.1)으로만** 보냅니다. 확장이 개발자나 제3자의 서버로 직접 보내는 정보는 없습니다.
- MoruDesk 앱은 요청을 처리하기 위해 이 정보를 사용자가 앱에서 설정한 AI 모델 서비스(예: 사용자가 연결한 LiteLLM 게이트웨이)로 보낼 수 있습니다. 그 처리는 해당 서비스의 방침을 따릅니다.

## 저장

확장은 MoruDesk 와의 연결 정보(짝짓기 정보, 설정)만 브라우저 안에 저장합니다. 페이지 내용은 확장에 저장하지 않습니다.

## 하지 않는 것

- 정보를 판매하지 않습니다.
- 확장의 목적(사용자가 요청한 웹 작업)과 관계없는 용도로 쓰거나 넘기지 않습니다.
- 신용 평가나 대출 심사에 쓰지 않습니다.

## 사용자의 선택

- 확장을 끄거나 삭제하면 모든 처리가 즉시 멈춥니다.
- 로그인·결제처럼 사람이 직접 해야 하는 단계는 사용자에게 넘깁니다.

## 문의

[GitHub 이슈](https://github.com/sort-tech/MoruDesk/issues)로 문의해 주세요.

---

# Privacy Policy · MoruDesk Browser Connector

Effective date: 2026-12-21

"MoruDesk 브라우저 연결" (MoruDesk Browser Connector, "the extension") lets the AI in the [MoruDesk](https://github.com/sort-tech/MoruDesk) desktop app carry out web tasks in the user's own browser at the user's request. It is based on the open-source [browse](https://github.com/anomalyco/browse) project (MIT).

## Information handled

While performing a task the user asked MoruDesk for, the extension handles the following for the tabs the AI uses:

- Page URL and title
- Page content (text, structure, screenshots)
- Clicks, typing and scrolling the AI performs on the user's behalf

## Where it goes

- The extension sends this information **only to the MoruDesk app running on the same computer (127.0.0.1)**. The extension sends nothing directly to the developer's or any third party's servers.
- To fulfil the request, the MoruDesk app may send this information to the AI model service the user configured in the app (for example, the user's own LiteLLM gateway). That processing is governed by that service's policy.

## Storage

The extension stores only its connection data with MoruDesk (pairing data and settings) in the browser. It does not store page content.

## What we do not do

- We do not sell user data.
- We do not use or transfer user data for purposes unrelated to the extension's single purpose (web tasks the user requested).
- We do not use or transfer user data to determine creditworthiness or for lending purposes.

## Your choices

- Disabling or removing the extension stops all processing immediately.
- Steps that a person must do, such as signing in or paying, are handed back to the user.

## Contact

Please open a [GitHub issue](https://github.com/sort-tech/MoruDesk/issues).
