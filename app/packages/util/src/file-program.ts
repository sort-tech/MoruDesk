/**
 * MoruDesk: the program a document opens in, by its extension, and the small coloured badge that stands for it. The
 * file preview's "Open in …" button and the file buttons in an answer share it, so one file looks the same in both.
 */
export type FileProgram = {
  readonly id: string
  /** The preview button's label key in the file plugin's dictionary. */
  readonly label: string
  readonly letter: string
  readonly color: string
  readonly dark: string
}

type Entry = FileProgram & { readonly match: RegExp }

const PROGRAMS: readonly Entry[] = [
  {
    id: "excel",
    label: "view.openInExcel",
    letter: "X",
    color: "#107C41",
    dark: "#185C37",
    match: /\.(?:xlsx|xlsm|xlsb|xls|ods|csv)$/i,
  },
  {
    id: "powerpoint",
    label: "view.openInPowerPoint",
    letter: "P",
    color: "#C43E1C",
    dark: "#8F2C14",
    match: /\.(?:pptx|ppt|odp)$/i,
  },
  {
    id: "word",
    label: "view.openInWord",
    letter: "W",
    color: "#185ABD",
    dark: "#103F91",
    match: /\.(?:docx|doc|rtf|odt)$/i,
  },
  {
    id: "hangul",
    label: "view.openInHangul",
    letter: "H",
    color: "#1F8FE5",
    dark: "#1565A8",
    match: /\.(?:hwpx|hwp)$/i,
  },
  { id: "pdf", label: "view.openInPdf", letter: "PDF", color: "#D93025", dark: "#A52714", match: /\.pdf$/i },
]

// Files an answer often hands over that no office program owns: they get a badge, not a preview button.
const OTHERS: readonly Entry[] = [
  {
    id: "image",
    label: "",
    letter: "IMG",
    color: "#7C5CC4",
    dark: "#5B3FA0",
    match: /\.(?:png|jpe?g|gif|webp|bmp|svg)$/i,
  },
  { id: "web", label: "", letter: "WEB", color: "#0E7490", dark: "#0B5566", match: /\.html?$/i },
  { id: "text", label: "", letter: "TXT", color: "#6B7280", dark: "#4B5563", match: /\.(?:md|txt|json)$/i },
]

/** The office program (or PDF viewer) a file opens in; undefined for any other file. */
export function officeProgram(path: string): FileProgram | undefined {
  return PROGRAMS.find((program) => program.match.test(path))
}

/** The badge an answer's file button shows; undefined for a file that stays a plain path, such as source code. */
export function fileBadge(path: string): FileProgram | undefined {
  return officeProgram(path) ?? OTHERS.find((item) => item.match.test(path))
}
