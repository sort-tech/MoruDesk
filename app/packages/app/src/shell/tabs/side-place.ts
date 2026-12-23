// MultiCode: the place beside the conversation shows either the side region (review, files, …) or session info, never
// both. Session info opened over the side region gives it back when it closes.

export type SidePlace = {
  /** The side region is open. */
  readonly side?: boolean
  /** Session info is open. */
  readonly info?: boolean
  /** Session info opened over the side region, which comes back when it closes. */
  readonly covered?: boolean
}

export function transitionSidePlace(place: SidePlace, region: "side" | "info", opened: boolean): Required<SidePlace> {
  const info = !!place.info

  if (region === "side") return { side: opened, info: info && !opened, covered: false }

  if (opened) return { side: false, info: true, covered: info ? !!place.covered : !!place.side }

  return { side: !!place.side || (info && !!place.covered), info: false, covered: false }
}
