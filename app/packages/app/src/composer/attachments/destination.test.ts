import { describe, expect, test } from "bun:test"
import { insideDirectory, uniqueFileName } from "./destination"

describe("uniqueFileName", () => {
  test("keeps a free name", () => {
    expect(uniqueFileName("매출.csv", [])).toBe("매출.csv")
  })

  test("numbers a taken name before the extension, ignoring case", () => {
    expect(uniqueFileName("매출.csv", ["매출.csv"])).toBe("매출 (2).csv")
    expect(uniqueFileName("Data.CSV", ["data.csv", "Data (2).CSV"])).toBe("Data (3).CSV")
  })

  test("numbers a name without an extension at its end", () => {
    expect(uniqueFileName("notes", ["notes"])).toBe("notes (2)")
    expect(uniqueFileName(".env", [".env"])).toBe(".env (2)")
  })
})

describe("insideDirectory", () => {
  test("a file under the folder is inside", () => {
    expect(insideDirectory("/Users/a/Documents/Default Project/data/x.csv", "/Users/a/Documents/Default Project")).toBe(
      true,
    )
  })

  test("Windows paths match whatever their separators and letter case", () => {
    expect(insideDirectory("C:\\Users\\a\\Documents\\Default Project\\x.csv", "c:/users/a/documents/default project/")).toBe(
      true,
    )
  })

  test("a file elsewhere, or in a folder that only shares the prefix, is outside", () => {
    expect(insideDirectory("C:\\Users\\a\\Downloads\\x.csv", "C:\\Users\\a\\Documents\\Default Project")).toBe(false)
    expect(insideDirectory("/p/project-old/x.csv", "/p/project")).toBe(false)
    expect(insideDirectory("/p/x.csv", undefined)).toBe(false)
  })
})
