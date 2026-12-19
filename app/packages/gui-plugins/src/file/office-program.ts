/** MoruDesk: the program a previewed file opens in, by its extension; undefined for files with none. */
export type OfficeProgram = { id: string; label: string; letter: string; color: string; dark: string }

const OFFICE_PROGRAMS: readonly (OfficeProgram & { match: RegExp })[] = [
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

export function officeProgram(path: string): OfficeProgram | undefined {
  return OFFICE_PROGRAMS.find((program) => program.match.test(path))
}
