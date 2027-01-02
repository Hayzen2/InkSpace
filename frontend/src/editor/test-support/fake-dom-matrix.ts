// The part of DOMMatrix that the view needs. Node has none.
export class FakeDOMMatrix {
  readonly a: number
  readonly b: number
  readonly c: number
  readonly d: number
  readonly e: number
  readonly f: number

  constructor([a, b, c, d, e, f]: number[]) {
    this.a = a
    this.b = b
    this.c = c
    this.d = d
    this.e = e
    this.f = f
  }

  inverse() {
    const { a, b, c, d, e, f } = this
    const area = a * d - b * c
    return new FakeDOMMatrix([
      d / area,
      -b / area,
      -c / area,
      a / area,
      (c * f - d * e) / area,
      (b * e - a * f) / area,
    ])
  }
}
