// `@betteroffice/fonts` imports its optional Chinese, Japanese and Korean add-on on demand. The add-on is about 33 MB,
// so the app aliases it to this module, which offers no faces: those scripts fall back to the bundled Latin faces.
// The Word preview draws them with the computer's own Korean face instead (`korean-fonts.ts`).
export const CJK_FONT_ASSET_URLS = undefined
