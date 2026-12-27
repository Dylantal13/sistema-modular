// xlsx se carga dinámicamente bajo demanda para evitar sumar ~280 KB al bundle inicial de Inventario/Carta

export type ImportMode = 'MENU' | 'INVENTORY';

export type TargetField =
  | 'ignore'
  | 'name'
  | 'price'
  | 'categoryName'
  | 'description'
  | 'sku'
  | 'barcode'
  | 'costPrice'
  | 'stock'
  | 'minStock'
  | 'ivaRate'
  | 'supplierName'
  | 'variants'
  | 'tags';

export interface ParsedSheetData {
  sheetName: string;
  headers: string[];
  rawRows: string[][];
  /** Índices de columna originales (omite columnas 100% vacías) */
  activeCols: number[];
  headerRowIndex: number;
  hasExplicitHeader: boolean;
  mapping: TargetField[];
  singleColumnMode: boolean;
}

export interface NormalizedImportRow {
  rowIndex: number;
  included: boolean;
  name: string;
  price: number;
  currency?: 'ARS' | 'USD' | 'EUR';
  categoryName: string;
  description?: string;
  sku?: string;
  barcode?: string;
  costPrice?: number;
  stock?: number;
  minStock?: number;
  ivaRate?: 'IVA_21' | 'IVA_105' | 'IVA_27' | 'IVA_0';
  supplierName?: string;
  variants?: Array<{ name: string; stock: number }>;
  menuTags?: string[];
  warning?: string;
}

const SKIP_ROW_RE = /^(total(\s+filas|\s+general)?|subtotal|suma|iva|descuento|observaciones|notas?|fecha|pagina|página|fin\s+de\s+lista)\b/i;

function normHeader(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9$%]+/g, ' ')
    .trim();
}

function cleanSectionTitle(raw: string): string {
  return raw
    .replace(/^[><=\-*•·\s]+|[><=\-*•·\s]+$/g, '')
    .replace(/^(rubro|categor[ií]a|secci[oó]n|familia)\s*[:\-–]\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanTextCell(raw: string): string {
  return raw.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Parsea un número puro o monto monetario en formato argentino/latino o inglés:
 * "$ 68.500,00" -> 68500 | "USD 35.90" -> 35.9 | "145.000,50" -> 145000.5 | "42.300 c/IVA" -> 42300 | "2x1 $22.000" -> 22000
 * Devuelve null si la celda es claramente texto descriptivo ("Pava 1.7L", "CONSULTAR", "-").
 */
export function parseSmartNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw ?? '').trim();
  if (!str || /^[-–—]+$/.test(str)) return null;

  // Caso promo con moneda explícita, ej: "2x1 $22.000" -> tomar el monto después del "$"
  const currencyToken = str.match(/(?:u\$s|usd|ars|\$)\s*(-?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|-?\d+(?:[.,]\d{1,2})?)/i);
  let candidate: string;
  if (currencyToken) {
    candidate = currencyToken[1];
  } else {
    // Limpiar sufijos habituales de precio/stock ("c/IVA", "s/IVA", "unid.", "aprox", "u.", "kg", "final")
    const stripped = str
      .replace(/^(aprox\.?|~|ars|usd|u\$s|\$)\s*/i, '')
      .replace(/\s*(c\/iva|s\/iva|mas\s*iva|\+\s*iva|final|unid(?:ades)?\.?|u\.?|pcs?|kg|gr?s?|lt?s?)\s*$/i, '')
      .trim();
    // Si todavía quedan letras, no es un número limpio (evita parsear "Pava 1.7L" o "Licuadora 600W")
    if (/[a-zA-Z]/.test(stripped)) return null;
    candidate = stripped.replace(/\s+/g, '');
  }

  if (!candidate || candidate === '-' || candidate === '.' || candidate === ',') return null;
  if (!/^-?[\d.,]+$/.test(candidate)) return null;

  const isNeg = candidate.startsWith('-');
  let cleaned = isNeg ? candidate.slice(1) : candidate;
  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');

  if (hasDot && hasComma) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasDot && !hasComma) {
    const parts = cleaned.split('.');
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  return isNeg ? -num : num;
}

const HEADER_KEYWORDS: Record<Exclude<TargetField, 'ignore'>, string[]> = {
  name: ['nombre', 'plato', 'producto', 'articulo', 'item', 'titulo', 'denominacion', 'comida', 'bebida', 'name', 'product', 'title', 'dish'],
  price: ['precio', 'precio venta', 'precio unitario', 'pvp', 'valor', 'importe', 'venta', 'unitario', 'p unit', 'precio publico', '$', 'price', 'amount'],
  costPrice: ['costo', 'precio costo', 'p costo', 'compra', 'cost', 'cost price', 'costo unitario'],
  categoryName: ['categoria', 'categ', 'rubro', 'familia', 'seccion', 'grupo', 'tipo', 'linea', 'departamento', 'category', 'section', 'group'],
  description: ['observaciones', 'observacion', 'notas', 'descripcion', 'detalle', 'ingredientes', 'info', 'description', 'details'],
  sku: ['sku', 'codigo', 'cod', 'code', 'plu', 'ref', 'referencia'],
  barcode: ['codigo de barras', 'cod barras', 'barcode', 'ean', 'ean13', 'upc'],
  stock: ['stock', 'stock disp', 'cantidad', 'cant', 'existencia', 'unidades', 'disponible', 'qty', 'quantity'],
  minStock: ['stock minimo', 'minimo', 'min stock', 'stock min', 'alerta'],
  ivaRate: ['iva', 'alicuota', 'alicuota iva', 'iva %'],
  supplierName: ['proveedor', 'proveedor habitual', 'supplier'],
  variants: ['variantes', 'talles', 'colores', 'variants'],
  tags: ['etiquetas', 'tags', 'tag', 'dieta', 'alergenos', 'caracteristicas'],
};

function matchHeaderKeyword(header: string, mode: ImportMode): TargetField | null {
  const h = normHeader(header);
  if (!h || h.length > 45) return null;

  // Coincidencias compuestas prioritarias
  if (/(precio|p)\s*(de\s*)?costo|^costo/.test(h)) return mode === 'INVENTORY' ? 'costPrice' : 'ignore';
  if (/stock\s*min|minimo|^min$/.test(h)) return mode === 'INVENTORY' ? 'minStock' : 'ignore';
  if (/barras|barcode|\bean\b|\bupc\b/.test(h)) return mode === 'INVENTORY' ? 'barcode' : 'ignore';
  if (/\b(sku|cod|codigo|plu|ref)\b/.test(h)) return mode === 'INVENTORY' ? 'sku' : 'ignore';
  if (/^iva|alicuota/.test(h)) return mode === 'INVENTORY' ? 'ivaRate' : 'ignore';
  if (/\bproveedor\b/.test(h)) return mode === 'INVENTORY' ? 'supplierName' : 'ignore';
  if (/\bvariantes?\b/.test(h)) return mode === 'INVENTORY' ? 'variants' : 'ignore';
  if (/\b(marca|fecha|actualiz|act)\b/.test(h)) return 'ignore';
  // "Descripción del Artículo" / "Detalle de Producto" -> es el NOMBRE principal, no observaciones
  if (/\b(articulo|producto|plato|item)\b/.test(h)) return 'name';

  for (const [field, keywords] of Object.entries(HEADER_KEYWORDS) as Array<[Exclude<TargetField, 'ignore'>, string[]]>) {
    if (
      mode === 'MENU' &&
      (field === 'sku' || field === 'barcode' || field === 'costPrice' || field === 'minStock' || field === 'ivaRate' || field === 'supplierName' || field === 'variants')
    ) continue;
    for (const kw of keywords) {
      if (h === kw || h.includes(kw)) return field;
    }
  }
  return null;
}

/**
 * Puntúa una fila candidata a encabezado (se evalúan las primeras 15 filas y se elige la de mayor puntaje).
 * Evita falsos positivos con filas de notas largas o títulos combinados.
 */
function scoreHeaderRow(row: string[]): number {
  const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length < 2) return -1;

  // Si la primera celda es "NOTA:" / "OBS:" o alguna celda es un párrafo largo (> 55 chars), penalizar fuerte
  if (/^(nota|notas|aviso|atencion|importante)\s*:?$/i.test(nonEmpty[0])) return -10;
  if (nonEmpty.some((c) => c.length > 55)) return -5;

  let keywordHits = 0;
  let numericCount = 0;
  for (const cell of nonEmpty) {
    if (parseSmartNumber(cell) !== null && !/[a-zA-Z]{2,}/.test(cell)) {
      numericCount++;
    }
    const matched = matchHeaderKeyword(cell, 'INVENTORY');
    const h = normHeader(cell);
    if (matched && matched !== 'ignore') {
      keywordHits++;
    } else if (/\b(proveedor|marca|fecha|sku|cod|rubro|categ|stock|precio|articulo|producto|observaciones|notas)\b/.test(h)) {
      keywordHits++;
    }
  }

  if (keywordHits < 2) return -1;
  return keywordHits * 4 + nonEmpty.length - numericCount * 3;
}

/** Analiza estadísticamente las columnas si el encabezado no las resolvió */
function inferMappingHeuristically(
  headers: string[],
  dataRows: string[][],
  mode: ImportMode,
): TargetField[] {
  const colCount = headers.length;
  const mapping: TargetField[] = new Array(colCount).fill('ignore');
  const used = new Set<TargetField>();

  // 1. Primera pasada: por nombre de encabezado
  for (let c = 0; c < colCount; c++) {
    const matched = matchHeaderKeyword(headers[c] ?? '', mode);
    if (matched && matched !== 'ignore' && !used.has(matched)) {
      mapping[c] = matched;
      used.add(matched);
    }
  }

  // 2. Segunda pasada: análisis de contenido para columnas sin asignar
  const sample = dataRows.filter((r) => r.filter((x) => x.trim() !== '').length >= 2).slice(0, 60);
  interface ColStats {
    col: number;
    nonEmpty: number;
    numericRatio: number;
    currencyRatio: number;
    intRatio: number;
    avgNum: number;
    avgLen: number;
    uniqueRatio: number;
    skuLikeRatio: number;
  }

  const stats: ColStats[] = [];
  for (let c = 0; c < colCount; c++) {
    if (mapping[c] !== 'ignore') continue;
    // Si el header ya dijo explícitamente que es Marca/Proveedor/Fecha, respetarlo
    if (/\b(proveedor|marca|fecha|actualiz|act)\b/.test(normHeader(headers[c] ?? ''))) continue;

    const vals = sample.map((r) => (r[c] ?? '').trim()).filter(Boolean);
    if (vals.length === 0) continue;

    const nums: number[] = [];
    let currencyHits = 0;
    let intHits = 0;
    let skuHits = 0;
    let totalLen = 0;

    for (const v of vals) {
      totalLen += v.length;
      if (/\$|ars|usd/i.test(v)) currencyHits++;
      if (/^[A-Z0-9]{2,12}(-[A-Z0-9]{1,6})?$/i.test(v) && /\d/.test(v) && !/^\d+$/.test(v)) skuHits++;
      const n = parseSmartNumber(v);
      if (n !== null) {
        nums.push(n);
        if (Number.isInteger(n) && n >= 0) intHits++;
      }
    }

    const uniqueCount = new Set(vals.map((v) => v.toLowerCase())).size;
    stats.push({
      col: c,
      nonEmpty: vals.length,
      numericRatio: nums.length / vals.length,
      currencyRatio: currencyHits / vals.length,
      intRatio: nums.length > 0 ? intHits / nums.length : 0,
      avgNum: nums.length > 0 ? nums.reduce((a, b) => a + b, 0) / nums.length : 0,
      avgLen: totalLen / vals.length,
      uniqueRatio: uniqueCount / vals.length,
      skuLikeRatio: skuHits / vals.length,
    });
  }

  if (!used.has('price')) {
    const priceCandidates = stats
      .filter((s) => s.numericRatio >= 0.45 && s.avgNum > 0)
      .sort((a, b) => (b.currencyRatio - a.currencyRatio) || (b.avgNum - a.avgNum));
    if (priceCandidates[0]) {
      mapping[priceCandidates[0].col] = 'price';
      used.add('price');
    }
  }

  if (mode === 'INVENTORY' && !used.has('costPrice')) {
    const costCand = stats
      .filter((s) => mapping[s.col] === 'ignore' && s.numericRatio >= 0.5 && s.avgNum >= 50)
      .sort((a, b) => b.avgNum - a.avgNum);
    if (costCand[0]) {
      mapping[costCand[0].col] = 'costPrice';
      used.add('costPrice');
    }
  }

  if (!used.has('stock')) {
    const stockCand = stats
      .filter((s) => mapping[s.col] === 'ignore' && s.numericRatio >= 0.5 && s.intRatio >= 0.75)
      .sort((a, b) => a.avgNum - b.avgNum);
    if (stockCand[0]) {
      mapping[stockCand[0].col] = 'stock';
      used.add('stock');
    }
  }

  if (mode === 'INVENTORY' && !used.has('sku')) {
    const skuCand = stats.find(
      (s) => mapping[s.col] === 'ignore' && s.skuLikeRatio >= 0.5 && s.avgLen <= 16,
    );
    if (skuCand) {
      mapping[skuCand.col] = 'sku';
      used.add('sku');
    }
  }

  if (!used.has('name')) {
    const textCols = stats
      .filter((s) => mapping[s.col] === 'ignore' && s.numericRatio < 0.3)
      .sort((a, b) => b.uniqueRatio - a.uniqueRatio || a.col - b.col);
    if (textCols[0]) {
      mapping[textCols[0].col] = 'name';
      used.add('name');
    }
  }

  if (!used.has('categoryName')) {
    const catCand = stats
      .filter(
        (s) =>
          mapping[s.col] === 'ignore' &&
          s.numericRatio < 0.3 &&
          s.uniqueRatio <= 0.65 &&
          s.avgLen <= 32,
      )
      .sort((a, b) => a.uniqueRatio - b.uniqueRatio);
    if (catCand[0]) {
      mapping[catCand[0].col] = 'categoryName';
      used.add('categoryName');
    }
  }

  if (!used.has('description')) {
    const descCand = stats
      .filter((s) => mapping[s.col] === 'ignore' && s.numericRatio < 0.3 && s.avgLen >= 18)
      .sort((a, b) => b.avgLen - a.avgLen);
    if (descCand[0]) {
      mapping[descCand[0].col] = 'description';
      used.add('description');
    }
  }

  return mapping;
}

/** Extrae nombre + precio de una línea de 1 sola columna tipo "Milanesa Napolitana $13.800" */
function parseSingleColumnLine(line: string): { name: string; price: number } | null {
  const clean = line.trim();
  if (!clean) return null;
  const match = clean.match(/^(.*?)[\s\-–—:]*\$?\s*(\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+)\s*$/);
  if (!match) return null;
  const name = match[1].replace(/[\s\-–—:.]+$/, '').trim();
  const price = parseSmartNumber(match[2]);
  if (!name || price === null) return null;
  return { name, price };
}

export async function parseWorkbookSheets(buffer: ArrayBuffer, mode: ImportMode): Promise<ParsedSheetData[]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array' });
  const results: ParsedSheetData[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      blankrows: false,
      defval: '',
      raw: false, // preserva ceros a la izquierda (ej. "00101") y valores evaluados de fórmulas
    });

    const stringRows: string[][] = matrix
      .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
      .filter((r) => r.some((c) => c !== ''));

    if (stringRows.length === 0) continue;

    const maxCols = Math.min(24, Math.max(...stringRows.map((r) => r.length), 1));
    const padded = stringRows.map((r) => {
      const copy = r.slice(0, maxCols);
      while (copy.length < maxCols) copy.push('');
      return copy;
    });

    // Descartar columnas 100% vacías (ej. columna H intermedia vacía)
    const activeCols = Array.from({ length: maxCols }, (_, c) => c).filter((c) =>
      padded.some((r) => r[c] !== ''),
    );
    if (activeCols.length === 0) continue;

    const compact = padded.map((r) => activeCols.map((c) => r[c]));

    // Modo 1 sola columna
    if (activeCols.length === 1) {
      results.push({
        sheetName,
        headers: ['Línea (Nombre + Precio)'],
        rawRows: compact,
        activeCols,
        headerRowIndex: -1,
        hasExplicitHeader: false,
        mapping: ['name'],
        singleColumnMode: true,
      });
      continue;
    }

    // Buscar la MEJOR fila de encabezados dentro de las primeras 15 filas
    let bestHeaderIdx = -1;
    let bestScore = -1;
    for (let i = 0; i < Math.min(15, compact.length); i++) {
      const score = scoreHeaderRow(compact[i]);
      if (score > bestScore) {
        bestScore = score;
        bestHeaderIdx = i;
      }
    }

    const hasExplicitHeader = bestHeaderIdx >= 0;
    const headers = hasExplicitHeader
      ? compact[bestHeaderIdx].map((h, idx) => h || `Columna ${idx + 1}`)
      : Array.from({ length: activeCols.length }, (_, idx) => `Columna ${idx + 1}`);
    const dataRows = hasExplicitHeader ? compact.slice(bestHeaderIdx + 1) : compact;
    const mapping = inferMappingHeuristically(headers, dataRows, mode);

    results.push({
      sheetName,
      headers,
      rawRows: dataRows,
      activeCols,
      headerRowIndex: bestHeaderIdx,
      hasExplicitHeader,
      mapping,
      singleColumnMode: false,
    });
  }

  return results;
}

/** Aplica el mapeo de columnas y normaliza las filas listas para vista previa e importación */
export function buildNormalizedRows(
  sheet: ParsedSheetData,
  mapping: TargetField[],
  mode: ImportMode,
  allowZeroPrice = false,
  multiCurrencyEnabled = false,
): NormalizedImportRow[] {
  const out: NormalizedImportRow[] = [];
  let currentSectionCategory = '';
  const canonicalCategoryMap = new Map<string, string>();
  const seenSkus = new Set<string>();
  const seenExactKeys = new Set<string>();

  const normalizeCategory = (raw: string): string => {
    const cleaned = cleanTextCell(raw);
    if (!cleaned) return '';
    const key = cleaned.toLowerCase();
    const existing = canonicalCategoryMap.get(key);
    if (existing) return existing;
    const pretty =
      cleaned === cleaned.toUpperCase() || cleaned === cleaned.toLowerCase()
        ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase()
        : cleaned;
    canonicalCategoryMap.set(key, pretty);
    return pretty;
  };

  if (sheet.singleColumnMode) {
    sheet.rawRows.forEach((row, idx) => {
      const line = cleanTextCell(row[0] ?? '');
      if (!line || SKIP_ROW_RE.test(line)) return;
      const parsed = parseSingleColumnLine(line);
      if (parsed) {
        out.push({
          rowIndex: idx,
          included: true,
          name: parsed.name,
          price: parsed.price,
          categoryName: currentSectionCategory,
        });
      } else if (line.length <= 50 && !/\d{3,}/.test(line)) {
        currentSectionCategory = normalizeCategory(cleanSectionTitle(line));
      }
    });
    return out;
  }

  const colOf = (field: TargetField) => mapping.findIndex((m) => m === field);
  const nameCol = colOf('name');
  const priceCol = colOf('price');
  const catCol = colOf('categoryName');
  const descCol = colOf('description');
  const skuCol = colOf('sku');
  const barcodeCol = colOf('barcode');
  const costCol = colOf('costPrice');
  const stockCol = colOf('stock');
  const minStockCol = colOf('minStock');
  const ivaCol = colOf('ivaRate');
  const supplierCol = colOf('supplierName');
  const variantsCol = colOf('variants');
  const tagsCol = colOf('tags');

  sheet.rawRows.forEach((row, idx) => {
    const nonEmptyCells = row.map((c, i) => ({ c: c.trim(), i })).filter((x) => x.c !== '');
    if (nonEmptyCells.length === 0) return;

    // Omitir filas de totales / pie de tabla (chequeando primera celda no vacía o cualquier celda clave)
    if (SKIP_ROW_RE.test(nonEmptyCells[0].c) || nonEmptyCells.some((x) => /^fin\s+de\s+lista$/i.test(x.c))) {
      return;
    }

    // Detectar fila separadora de categoría (solo 1 celda con texto, o texto repetido por merge)
    const distinctTexts = new Set(nonEmptyCells.map((x) => x.c));
    if (distinctTexts.size === 1) {
      const text = nonEmptyCells[0].c;
      if (parseSmartNumber(text) === null && text.length <= 65) {
        currentSectionCategory = normalizeCategory(cleanSectionTitle(text));
      }
      return;
    }

    const rawName = nameCol >= 0 ? cleanTextCell(row[nameCol] ?? '') : '';
    if (!rawName || SKIP_ROW_RE.test(rawName)) return;

    const rawPriceCell = priceCol >= 0 ? (row[priceCol] ?? '').trim() : '';
    const isUsdPrice = /\b(usd|u\$s)\b/i.test(rawPriceCell);
    const isEurPrice = /\b(eur|€)\b/i.test(rawPriceCell);
    const rowCurrency: 'ARS' | 'USD' | 'EUR' = isUsdPrice ? 'USD' : isEurPrice ? 'EUR' : 'ARS';
    const isPromoText = /\d+\s*x\s*\d+/i.test(rawPriceCell);
    const parsedPrice = priceCol >= 0 ? parseSmartNumber(rawPriceCell) : null;

    const warnings: string[] = [];
    let price = 0;
    let priceInvalid = false;

    if (parsedPrice === null) {
      priceInvalid = true;
      if (!allowZeroPrice) warnings.push('Sin precio válido');
    } else if (parsedPrice < 0) {
      priceInvalid = true;
      warnings.push(`Precio negativo (${parsedPrice})`);
    } else {
      price = parsedPrice;
      if (isUsdPrice && !multiCurrencyEnabled) warnings.push('Precio en USD (revisar)');
      if (isEurPrice && !multiCurrencyEnabled) warnings.push('Precio en EUR (revisar)');
      if (isPromoText) warnings.push('Promo en precio');
    }

    const rawCat = catCol >= 0 ? (row[catCol] ?? '').trim() : '';
    const categoryName = normalizeCategory(rawCat) || currentSectionCategory;
    const description = descCol >= 0 ? cleanTextCell(row[descCol] ?? '') || undefined : undefined;
    const rawSku = skuCol >= 0 ? cleanTextCell(row[skuCol] ?? '') : '';
    const sku = rawSku ? rawSku.toUpperCase() : undefined;

    const costRaw = costCol >= 0 ? parseSmartNumber(row[costCol]) : null;
    const costPrice = costRaw !== null && costRaw >= 0 ? costRaw : undefined;

    const rawStockCell = stockCol >= 0 ? (row[stockCol] ?? '').trim() : '';
    const stockRaw = stockCol >= 0 ? parseSmartNumber(rawStockCell) : null;
    let stock: number | undefined;
    if (stockRaw !== null) {
      if (stockRaw < 0) {
        stock = 0;
        warnings.push(`Stock negativo (${stockRaw} → 0)`);
      } else {
        stock = Math.round(stockRaw);
      }
    } else if (/^(sin\s*stock|s\/d|agotado|no\s*hay)$/i.test(rawStockCell)) {
      stock = 0;
    }

    const minStockRaw = minStockCol >= 0 ? parseSmartNumber(row[minStockCol]) : null;
    const minStock = minStockRaw !== null && minStockRaw >= 0 ? Math.round(minStockRaw) : undefined;
    const rawTags = tagsCol >= 0 ? (row[tagsCol] ?? '').trim() : '';
    const menuTags = rawTags
      ? rawTags.split(/[,;|]/).map((t) => t.trim()).filter(Boolean).slice(0, 10)
      : undefined;

    // Detección de duplicados exactos o por SKU
    let isExactDuplicate = false;
    const exactKey = `${(sku ?? '').toLowerCase()}|${rawName.toLowerCase()}|${price}`;
    if (seenExactKeys.has(exactKey)) {
      isExactDuplicate = true;
      warnings.push('Fila duplicada');
    } else {
      seenExactKeys.add(exactKey);
      if (sku) {
        if (seenSkus.has(sku)) {
          warnings.push(`SKU duplicado (${sku})`);
        } else {
          seenSkus.add(sku);
        }
      }
    }

    const shouldInclude = !isExactDuplicate && (allowZeroPrice ? parsedPrice === null || parsedPrice >= 0 : !priceInvalid && price > 0);

    const barcodeRaw = barcodeCol >= 0 ? (row[barcodeCol] ?? '').trim() : '';
    const barcode = barcodeRaw ? barcodeRaw.slice(0, 60) : undefined;

    const ivaRaw = ivaCol >= 0 ? (row[ivaCol] ?? '').trim().toUpperCase().replace(',', '.') : '';
    let ivaRate: 'IVA_21' | 'IVA_105' | 'IVA_27' | 'IVA_0' | undefined;
    if (ivaRaw) {
      if (ivaRaw.includes('10.5') || ivaRaw === 'IVA_105') ivaRate = 'IVA_105';
      else if (ivaRaw.includes('27') || ivaRaw === 'IVA_27') ivaRate = 'IVA_27';
      else if (ivaRaw === '0' || ivaRaw === '0%' || ivaRaw === 'IVA_0' || ivaRaw.includes('EXENTO')) ivaRate = 'IVA_0';
      else if (ivaRaw.includes('21') || ivaRaw === 'IVA_21') ivaRate = 'IVA_21';
    }

    const supplierRaw = supplierCol >= 0 ? cleanTextCell(row[supplierCol] ?? '') : '';
    const supplierName = supplierRaw || undefined;

    const variantsRaw = variantsCol >= 0 ? (row[variantsCol] ?? '').trim() : '';
    let variants: Array<{ name: string; stock: number }> | undefined;
    if (variantsRaw) {
      const parsedVars = variantsRaw
        .split('|')
        .map((chunk) => chunk.trim())
        .filter(Boolean)
        .map((chunk) => {
          const colonIdx = chunk.lastIndexOf(':');
          if (colonIdx > 0) {
            const vName = chunk.slice(0, colonIdx).trim();
            const vStock = Math.max(0, parseInt(chunk.slice(colonIdx + 1).trim(), 10) || 0);
            return vName ? { name: vName, stock: vStock } : null;
          }
          return { name: chunk, stock: 0 };
        })
        .filter((v): v is { name: string; stock: number } => Boolean(v));
      if (parsedVars.length > 0) variants = parsedVars;
    }

    out.push({
      rowIndex: idx,
      included: shouldInclude,
      name: rawName,
      price,
      currency: rowCurrency,
      categoryName,
      description,
      sku,
      barcode,
      costPrice,
      stock,
      minStock,
      ivaRate,
      supplierName,
      variants,
      menuTags,
      warning: warnings.length > 0 ? warnings.join(' · ') : undefined,
    });
  });

  return out;
}

/** Genera y descarga un Excel modelo listo para completar */
export async function downloadImportTemplate(mode: ImportMode) {
  const XLSX = await import('xlsx');
  const rows =
    mode === 'MENU'
      ? [
          {
            Nombre: 'Hamburguesa Doble Cheddar',
            Categoria: 'Hamburguesas',
            Precio: 12500,
            Descripcion: 'Doble medallón 180g, cheddar fundido, panceta y papas fritas',
            Etiquetas: 'Destacado',
            Stock: '',
          },
          {
            Nombre: 'Ensalada Caesar Veggie',
            Categoria: 'Ensaladas',
            Precio: 9200,
            Descripcion: 'Mix de verdes, crutones, parmesano y aderezo caesar',
            Etiquetas: 'Vegetariano, Sin TACC',
            Stock: '',
          },
          {
            Nombre: 'Coca-Cola 500ml',
            Categoria: 'Bebidas',
            Precio: 2800,
            Descripcion: 'Botella bien fría',
            Etiquetas: '',
            Stock: 36,
          },
        ]
      : [
          {
            SKU: 'FER-001',
            'Codigo de Barras': '7790001000012',
            Nombre: 'Martillo Carpintero 500g',
            Categoria: 'Herramientas',
            'Precio Venta': 12500,
            'Precio Costo': 8200,
            Stock: 20,
            'Stock Minimo': 5,
            'IVA (%)': 21,
            Proveedor: 'Distribuidora Central',
            Variantes: '',
            Descripcion: 'Mango de fibra de vidrio reforzado',
          },
          {
            SKU: 'IND-014',
            'Codigo de Barras': '7790001000142',
            Nombre: 'Remera Algodón Premium',
            Categoria: 'Indumentaria',
            'Precio Venta': 24000,
            'Precio Costo': 13500,
            Stock: 19,
            'Stock Minimo': 4,
            'IVA (%)': 21,
            Proveedor: 'Textil Sur',
            Variantes: 'S / Negro:5 | M / Negro:10 | L / Blanco:4',
            Descripcion: '100% algodón peinado (formato variantes: Nombre:Stock separados por |)',
          },
        ];

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, mode === 'MENU' ? 'Carta QR' : 'Inventario');
  XLSX.writeFile(wb, mode === 'MENU' ? 'plantilla-carta-qr.xlsx' : 'plantilla-inventario.xlsx');
}
