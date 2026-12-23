/**
 * Generador 100% local de códigos de barras Code 128B en SVG vectorial
 * (sin llamadas externas; apto para planchas A4 y rollos térmicos).
 */
const CODE128_PATTERNS: string[] = [
  '212222','222122','222221','121223','121322','131222','122213','122312','132212','221213',
  '221312','231212','112232','122132','122231','113222','123122','123221','223211','221132',
  '221231','213212','223112','312131','311222','321122','321221','312212','322112','322211',
  '212123','212321','232121','111323','131123','131321','112313','132113','132311','211313',
  '231113','231311','112133','112331','132131','113123','113321','133121','313121','211331',
  '231131','213113','213311','213131','311123','311321','331121','312113','312311','332111',
  '314111','221411','431111','111224','111422','121124','121421','141122','141221','112214',
  '112412','122114','122411','142112','142211','241211','221114','413111','241112','134111',
  '111242','121142','121241','114212','124112','124211','411212','421112','421211','212141',
  '214121','412121','111143','111341','131141','114113','114311','411113','411311','113141',
  '114131','311141','411131','211412','211214','211232','2331112',
];

function sanitizeCode128B(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/[^\x20-\x7E]/g, '')
    .slice(0, 40);
}

export function renderCode128Svg(
  rawValue: string,
  opts: { height?: number; moduleWidth?: number; showText?: boolean } = {},
): string {
  const value = sanitizeCode128B(rawValue);
  if (!value) return '';

  const height = opts.height ?? 38;
  const moduleWidth = opts.moduleWidth ?? 1.4;
  const showText = opts.showText !== false;

  const START_B = 104;
  const STOP = 106;
  const codes: number[] = [START_B];
  let checksum = START_B;

  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i) - 32;
    codes.push(code);
    checksum += code * (i + 1);
  }
  codes.push(checksum % 103);
  codes.push(STOP);

  const quiet = 8;
  let x = quiet;
  const rects: string[] = [];

  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    if (!pattern) continue;
    for (let i = 0; i < pattern.length; i++) {
      const w = Number(pattern[i]) * moduleWidth;
      if (i % 2 === 0) {
        rects.push(`<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${height}" fill="#000"/>`);
      }
      x += w;
    }
  }

  const totalWidth = Math.ceil(x + quiet);
  const totalHeight = showText ? height + 13 : height;
  const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${totalHeight}" width="100%" height="${totalHeight}" preserveAspectRatio="xMidYMid meet">
    <rect width="${totalWidth}" height="${totalHeight}" fill="#fff"/>
    ${rects.join('')}
    ${showText ? `<text x="${(totalWidth / 2).toFixed(1)}" y="${height + 10}" text-anchor="middle" font-family="Consolas,monospace" font-size="9" fill="#000">${escaped}</text>` : ''}
  </svg>`;
}
