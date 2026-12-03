// UPC-A and EAN-13 barcodes drawn as SVG, with no outside library. A 12-digit UPC-A is drawn as EAN-13 with a leading 0,
// which is exactly how UPC-A is printed. Used to show a store's register coupon barcode on the shopper's phone.

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

export function checkDigitOk(digits) {
  if (!/^\d{12,13}$/.test(digits)) return false;
  let total = 0;
  for (let i = 1; i < digits.length; i++) total += Number(digits[digits.length - 1 - i]) * (i % 2 === 1 ? 3 : 1);
  return (10 - (total % 10)) % 10 === Number(digits[digits.length - 1]);
}

// The 95 modules of an EAN-13 (1 = bar).
export function eanModules(digits) {
  const d = digits.length === 12 ? '0' + digits : digits;
  if (!/^\d{13}$/.test(d)) throw new Error('needs 12 or 13 digits');
  const par = PARITY[Number(d[0])];
  let bits = '101';
  for (let i = 1; i <= 6; i++) bits += (par[i - 1] === 'L' ? L : G)[Number(d[i])];
  bits += '01010';
  for (let i = 7; i <= 12; i++) bits += R[Number(d[i])];
  return bits + '101';
}

// An SVG element, sized to the width you give it. Quiet zones (blank margins) are included so scanners read it.
export function barcodeSvg(digits, widthPx) {
  const bits = eanModules(digits);
  const quiet = 11, total = bits.length + quiet * 2, h = 60;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + total + ' ' + h);
  svg.setAttribute('width', String(widthPx || 300));
  svg.setAttribute('height', String(Math.round((widthPx || 300) * h / total)));
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Coupon barcode ' + digits);
  const bg = document.createElementNS(ns, 'rect');
  bg.setAttribute('width', String(total)); bg.setAttribute('height', String(h)); bg.setAttribute('fill', '#ffffff');
  svg.append(bg);
  let x = 0;
  while (x < bits.length) {
    if (bits[x] === '1') {
      let w = 1; while (bits[x + w] === '1') w++;
      const r = document.createElementNS(ns, 'rect');
      r.setAttribute('x', String(quiet + x)); r.setAttribute('y', '0'); r.setAttribute('width', String(w)); r.setAttribute('height', String(h)); r.setAttribute('fill', '#000000');
      svg.append(r); x += w;
    } else x++;
  }
  return svg;
}
