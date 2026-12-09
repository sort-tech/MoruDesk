// MultiCode: the "multicode" wordmark on the OpenCode logo's 6-unit pixel grid, in a 228×42 box.
// `strong` marks the "code" half, drawn in the stronger colour like "code" in the original logo.
export const MULTICODE_WIDTH = 228

export const MULTICODE_HEIGHT = 42

export const MULTICODE_LETTERS: readonly { d: string; counter?: string; strong?: boolean }[] = [
  { d: "M0 6H30V36H24V12H18V36H12V12H6V36H0V6Z" },
  { d: "M36 6H42V30H54V6H60V36H36V6Z" },
  { d: "M66 0H72V36H66V0Z" },
  { d: "M84 0H90V6H96V12H90V30H96V36H84V12H78V6H84V0Z" },
  { d: "M102 0H108V6H102V0ZM102 12H108V36H102V12Z" },
  { d: "M138 12H120V30H138V36H114V6H138V12Z", counter: "M138 30H120V18H138V30Z", strong: true },
  { d: "M162 12H150V30H162V12ZM168 36H144V6H168V36Z", counter: "M162 30H150V18H162V30Z", strong: true },
  { d: "M192 12H180V30H192V12ZM198 36H174V6H192V0H198V36Z", counter: "M192 30H180V18H192V30Z", strong: true },
  { d: "M210 12V18H222V12H210ZM228 24H210V30H228V36H204V6H228V24Z", counter: "M228 24V30H210V24H228Z", strong: true },
]
