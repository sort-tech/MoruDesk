// MultiCode: the app's wordmark on the OpenCode logo's 6-unit pixel grid. MoruDesk: "morudesk" in a 234×42 box.
// `strong` marks the "desk" half, drawn in the stronger colour like "code" in the original logo.
export const MULTICODE_WIDTH = 234

export const MULTICODE_HEIGHT = 42

export const MULTICODE_LETTERS: readonly { d: string; counter?: string; strong?: boolean }[] = [
  // m o r u
  { d: "M0 6H30V36H24V12H18V36H12V12H6V36H0V6Z" },
  { d: "M54 12H42V30H54V12ZM60 36H36V6H60V36Z", counter: "M54 30H42V18H54V30Z" },
  { d: "M66 6H84V12H72V36H66V6Z" },
  { d: "M90 6H96V30H108V6H114V36H90V6Z" },
  // d e s k
  { d: "M138 12H126V30H138V12ZM144 36H120V6H138V0H144V36Z", counter: "M138 30H126V18H138V30Z", strong: true },
  { d: "M156 12V18H168V12H156ZM174 24H156V30H174V36H150V6H174V24Z", counter: "M174 24V30H156V24H174Z", strong: true },
  { d: "M180 6H204V12H186V18H204V36H180V30H198V24H180V6Z", strong: true },
  {
    d: "M210 0H216V18H222V12H228V6H234V12H228V18H222V24H228V30H234V36H228V30H222V24H216V36H210V0Z",
    strong: true,
  },
]
