// Fixed-point camera coordinates retain the point under the cursor even when
// two adjacent pixels represent distances smaller than a JavaScript double.
export class View {
  constructor() { this.reset(); }
  reset() { this.zoom=0; this.bits=48; this.x=0n; this.y=0n; }
  ensure(bits) {
    if(bits<=this.bits) return;
    const shift=BigInt(bits-this.bits);
    this.x<<=shift; this.y<<=shift; this.bits=bits;
  }
  offset(mmAtUnitZoom, zoom=this.zoom) {
    const level=Math.floor(zoom);
    const shift=this.bits-level-32;
    const mantissa=BigInt(Math.round(mmAtUnitZoom*2**(32+level-zoom)));
    return shift>=0 ? mantissa<<BigInt(shift) : mantissa>>BigInt(-shift);
  }
  move(x,y) { this.x+=this.offset(x); this.y+=this.offset(y); }
  zoomAt(value,x,y) {
    const next=Math.max(-1,value);
    this.ensure(Math.ceil(next)+48);
    this.x+=this.offset(x)-this.offset(x,next);
    this.y+=this.offset(y)-this.offset(y,next);
    this.zoom=next;
  }
  get center() {
    const shift=BigInt(this.bits-32);
    return [Number(this.x>>shift)/2**32,Number(this.y>>shift)/2**32];
  }
  // Coordinate modulo a power of two in a particular texture octave.
  phase(coord, exponent) {
    const shift=BigInt(this.bits-exponent-20);
    const value=shift>=0n ? coord>>shift : coord<<(-shift);
    return Number(value & ((1n<<30n)-1n))/2**20;
  }
}
