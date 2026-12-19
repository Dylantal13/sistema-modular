import * as XLSX from 'xlsx';

export type ImportMode = 'MENU' | 'INVENTORY';

export type TargetField =
  | 'ignore'
  | 'name'
  | 'price'
  | 'categoryName'
  | 'description'
  | 'sku'
  | 'costPrice'
  | 'stock'
  | 'minStock'
  | 'tags';

export interface ParsedSheetData {
  sheetName: string;
  headers: string[];
  rawRows: string[][];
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
  categoryName: string;
  description?: string;
  sku?: string;
  costPrice?: number;
  stock?: number;
  minStock?: number;
  menuTags?: string[];
  warning?: string;
}

const SKIP_ROW_RE = /^(total|subtotal|suma|iva|descuento|observaciones|notas|fecha|pagina|página)\b/i;

function normHeader(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9$%]+/g, ' ')
    .trim();
}

/**
 * Parsea números en formato argentino/latino o inglés:
 * "$ 12.500,50" -> 12500.5 | "$12.500" -> 12500 | "12,500.50" -> 12500.5 | "4500" -> 4500
 */
export function parseSmartNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const str = String(raw ?? '').trim();
  if (!str) return null;
  // Quitar moneda y espacios
  let cleaned = str.replace(/^(ars|usd|u\$s|\$)\s*/i, '').replace(/\s+/g, '');
  cleaned = cleaned.replace(/[^0-9.,-]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === ',') return null;

  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');

  if (hasDot && hasComma) {
    // El último separador es decimal
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      // 12.500,50 (AR/ES)
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // 12,500.50 (EN)
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma && !hasDot) {
    const parts = cleaned.split(',');
    // Si tiene 1 coma y 1-2 decimales -> decimal; si tiene 3 dígitos exactos después -> miles
    if (parts.length === 2 && parts[1].length <= 2) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasDot && !hasComma) {
    const parts = cleaned.split('.');
    // En Argentina "12.500" o "1.200.000" son miles (3 dígitos exactos tras el punto)
    if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3 && parts[0].length >= 1)) {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

const HEADER_KEYWORDS: Record<Exclude<TargetField, 'ignore'>, string[]> = {
  name: ['nombre', 'plato', 'producto', 'articulo', 'item', 'titulo', 'denominacion', 'comida', 'bebida', 'name', 'product', 'title', 'dish'],
  price: ['precio', 'precio venta', 'pvp', 'valor', 'importe', 'venta', 'unitario', 'p unit', 'p.unit', 'precio publico', '$', 'price', 'amount'],
  costPrice: ['costo', 'precio costo', 'p costo', 'compra', 'cost', 'cost price', 'costo unitario'],
  categoryName: ['categoria', 'rubro', 'familia', 'seccion', 'grupo', 'tipo', 'linea', 'departamento', 'category', 'section', 'group'],
  description: ['descripcion', 'detalle', 'ingredientes', 'observacion', 'info', 'notas', 'description', 'details'],
  sku: ['sku', 'codigo', 'cod', 'code', 'barcode', 'ean', 'plu', 'ref', 'referencia', 'id'],
  stock: ['stock', 'cantidad', 'cant', 'existencia', 'unidades', 'disponible', 'qty', 'quantity'],
  minStock: ['stock minimo', 'minimo', 'min stock', 'stock min', 'alerta', 'min'],
  tags: ['etiquetas', 'tags', 'tag', 'dieta', 'alergenos', 'caracteristicas'],
};

function matchHeaderKeyword(header: string, mode: ImportMode): TargetField | null {
  const h = normHeader(header);
  if (!h) return null;

  // Priorizar coincidencias exactas o compuestas antes que parciales
  if (/(precio|p)\s*(de\s*)?costo|^costo/.test(h)) return mode === 'INVENTORY' ? 'costPrice' : 'ignore';
  if (/stock\s*min|minimo|^min$/.test(h)) return mode === 'INVENTORY' ? 'minStock' : 'ignore';
  if (/^(sku|cod|codigo|ean|barcode|plu|ref)\b/.test(h)) return mode === 'INVENTORY' ? 'sku' : 'ignore';

  for (const [field, keywords] of Object.entries(HEADER_KEYWORDS) as Array<[Exclude<TargetField, 'ignore'>, string[]]>) {
    if (mode === 'MENU' && (field === 'sku' || field === 'costPrice' || field === 'minStock')) continue;
    for (const kw of keywords) {
      if (h === kw || h.includes(kw)) return field;
    }
  }
  return null;
}

/** Detecta si una fila parece ser encabezado (mayoría texto sin números monetarios) */
function isLikelyHeaderRow(row: string[]): boolean {
  const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length < 2) return false;
  let keywordHits = 0;
  let numericCount = 0;
  for (const cell of nonEmpty) {
    if (parseSmartNumber(cell) !== null && !/[a-zA-Z]{3,}/.test(cell)) {
      numericCount++;
    }
    if (matchHeaderKeyword(cell, 'INVENTORY')) {
      keywordHits++;
    }
  }
  if (keywordHits >= 2) return true;
  if (keywordHits >= 1 && numericCount === 0) return true;
  return false;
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
    if (matched && !used.has(matched)) {
      mapping[c] = matched;
      used.add(matched);
    }
  }

  // 2. Segunda pasada: análisis de contenido para columnas sin asignar
  const sample = dataRows.slice(0, 60);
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
    const vals = sample.map((r) => (r[c] ?? '').trim()).filter(Boolean);
    if (vals.length === 0) continue;

    let nums: number[] = [];
    let currencyHits = 0;
    let intHits = 0;
    let skuHits = 0;
    let totalLen = 0;

    for (const v of vals) {
      totalLen += v.length;
      if (/\$|ars/i.test(v)) currencyHits++;
      if (/^[A-Z0-9]{2,12}(-[A-Z0-9]{1,6})?$/i.test(v) && /\d/.test(v) && !/^\d+$/.test(v)) skuHits++;
      const n = parseSmartNumber(v);
      if (n !== null && !/[a-zA-Z]{3,}/.test(v)) {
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

  // Precio: columna numérica con símbolo $ o promedio más alto
  if (!used.has('price')) {
    const priceCandidates = stats
      .filter((s) => s.numericRatio >= 0.6 && s.avgNum > 0)
      .sort((a, b) => (b.currencyRatio - a.currencyRatio) || (b.avgNum - a.avgNum));
    if (priceCandidates[0]) {
      mapping[priceCandidates[0].col] = 'price';
      used.add('price');
    }
  }

  // Costo (solo inventario): segunda columna numérica con promedio alto si existe
  if (mode === 'INVENTORY' && !used.has('costPrice')) {
    const costCand = stats
      .filter((s) => mapping[s.col] === 'ignore' && s.numericRatio >= 0.6 && s.avgNum >= 50)
      .sort((a, b) => b.avgNum - a.avgNum);
    if (costCand[0]) {
      mapping[costCand[0].col] = 'costPrice';
      used.add('costPrice');
    }
  }

  // Stock: columna numérica entera con promedio bajo/medio
  if (!used.has('stock')) {
    const stockCand = stats
      .filter((s) => mapping[s.col] === 'ignore' && s.numericRatio >= 0.6 && s.intRatio >= 0.8)
      .sort((a, b) => a.avgNum - b.avgNum);
    if (stockCand[0]) {
      mapping[stockCand[0].col] = 'stock';
      used.add('stock');
    }
  }

  // SKU (solo inventario): códigos alfanuméricos cortos
  if (mode === 'INVENTORY' && !used.has('sku')) {
    const skuCand = stats.find(
      (s) => mapping[s.col] === 'ignore' && s.skuLikeRatio >= 0.5 && s.avgLen <= 16,
    );
    if (skuCand) {
      mapping[skuCand.col] = 'sku';
      used.add('sku');
    }
  }

  // Nombre: columna de texto con alta unicidad y longitud media
  if (!used.has('name')) {
    const textCols = stats
      .filter((s) => mapping[s.col] === 'ignore' && s.numericRatio < 0.3)
      .sort((a, b) => b.uniqueRatio - a.uniqueRatio || a.col - b.col);
    if (textCols[0]) {
      mapping[textCols[0].col] = 'name';
      used.add('name');
    }
  }

  // Categoría: columna de texto corta que se repite (baja unicidad)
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

  // Descripción: columna de texto larga restante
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

export function parseWorkbookSheets(buffer: ArrayBuffer, mode: ImportMode): ParsedSheetData[] {
  const wb = XLSX.read(buffer, { type: 'array' });
  const results: ParsedSheetData[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      blankrows: false,
      defval: '',
    });

    const stringRows: string[][] = matrix
      .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
      .filter((r) => r.some((c) => c !== ''));

    if (stringRows.length === 0) continue;

    // Calcular ancho máximo de columnas reales
    const maxCols = Math.min(20, Math.max(...stringRows.map((r) => r.length), 1));
    const padded = stringRows.map((r) => {
      const copy = r.slice(0, maxCols);
      while (copy.length < maxCols) copy.push('');
      return copy;
    });

    // Modo 1 sola columna (ej. lista pegada "Milanesa $12.500")
    const nonEmptyColsCount = Array.from({ length: maxCols }, (_, c) =>
      padded.some((r) => r[c] !== ''),
    ).filter(Boolean).length;

    if (nonEmptyColsCount === 1) {
      results.push({
        sheetName,
        headers: ['Línea (Nombre + Precio)'],
        rawRows: padded.map((r) => [r.find((c) => c !== '') ?? '']),
        headerRowIndex: -1,
        hasExplicitHeader: false,
        mapping: ['name'],
        singleColumnMode: true,
      });
      continue;
    }

    // Buscar fila de encabezados dentro de las primeras 8 filas
    let headerIdx = -1;
    for (let i = 0; i < Math.min(8, padded.length); i++) {
      if (isLikelyHeaderRow(padded[i])) {
        headerIdx = i;
        break;
      }
    }

    const hasExplicitHeader = headerIdx >= 0;
    const headers = hasExplicitHeader
      ? padded[headerIdx].map((h, idx) => h || `Columna ${idx + 1}`)
      : Array.from({ length: maxCols }, (_, idx) => `Columna ${idx + 1}`);
    const dataRows = hasExplicitHeader ? padded.slice(headerIdx + 1) : padded;
    const mapping = inferMappingHeuristically(headers, dataRows, mode);

    results.push({
      sheetName,
      headers,
      rawRows: dataRows,
      headerRowIndex: headerIdx,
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
): NormalizedImportRow[] {
  const out: NormalizedImportRow[] = [];
  let currentSectionCategory = '';

  if (sheet.singleColumnMode) {
    sheet.rawRows.forEach((row, idx) => {
      const line = (row[0] ?? '').trim();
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
      } else if (line.length <= 40 && !/\d{3,}/.test(line)) {
        // Fila título de categoría (ej. "HAMBURGUESAS" o "=== BEBIDAS ===")
        currentSectionCategory = line.replace(/^[=\-*•\s]+|[=\-*•\s]+$/g, '').trim();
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
  const costCol = colOf('costPrice');
  const stockCol = colOf('stock');
  const minStockCol = colOf('minStock');
  const tagsCol = colOf('tags');

  sheet.rawRows.forEach((row, idx) => {
    const nonEmptyCells = row.map((c, i) => ({ c: c.trim(), i })).filter((x) => x.c !== '');
    if (nonEmptyCells.length === 0) return;

    // Detectar fila separadora de categoría (solo 1 celda con texto corto y sin precio)
    if (nonEmptyCells.length === 1) {
      const text = nonEmptyCells[0].c;
      if (!SKIP_ROW_RE.test(text) && parseSmartNumber(text) === null && text.length <= 45) {
        currentSectionCategory = text.replace(/^[=\-*•\s]+|[=\-*•\s]+$/g, '').trim();
      }
      return;
    }

    const rawName = nameCol >= 0 ? (row[nameCol] ?? '').trim() : '';
    if (!rawName || SKIP_ROW_RE.test(rawName)) return;

    const rawPrice = priceCol >= 0 ? parseSmartNumber(row[priceCol]) : null;
    const price = rawPrice !== null && rawPrice >= 0 ? rawPrice : 0;
    const rawCat = catCol >= 0 ? (row[catCol] ?? '').trim() : '';
    const categoryName = rawCat || currentSectionCategory;
    const description = descCol >= 0 ? (row[descCol] ?? '').trim() || undefined : undefined;
    const sku = skuCol >= 0 ? (row[skuCol] ?? '').trim() || undefined : undefined;
    const costRaw = costCol >= 0 ? parseSmartNumber(row[costCol]) : null;
    const costPrice = costRaw !== null && costRaw >= 0 ? costRaw : undefined;
    const stockRaw = stockCol >= 0 ? parseSmartNumber(row[stockCol]) : null;
    const stock = stockRaw !== null && stockRaw >= 0 ? Math.round(stockRaw) : undefined;
    const minStockRaw = minStockCol >= 0 ? parseSmartNumber(row[minStockCol]) : null;
    const minStock = minStockRaw !== null && minStockRaw >= 0 ? Math.round(minStockRaw) : undefined;
    const rawTags = tagsCol >= 0 ? (row[tagsCol] ?? '').trim() : '';
    const menuTags = rawTags
      ? rawTags.split(/[,;|]/).map((t) => t.trim()).filter(Boolean).slice(0, 10)
      : undefined;

    let warning: string | undefined;
    if (!allowZeroPrice && price <= 0) {
      warning = mode === 'MENU' ? 'Sin precio detectado ($0)' : 'Sin precio ($0)';
    }

    out.push({
      rowIndex: idx,
      included: allowZeroPrice ? true : price > 0,
      name: rawName,
      price,
      categoryName,
      description,
      sku,
      costPrice,
      stock,
      minStock,
      menuTags,
      warning,
    });
  });

  return out;
}

/** Genera y descarga un Excel modelo listo para completar */
export function downloadImportTemplate(mode: ImportMode) {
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
            Nombre: 'Martillo Carpintero 500g',
            Categoria: 'Herramientas',
            'Precio Venta': 12500,
            'Precio Costo': 8200,
            Stock: 20,
            'Stock Minimo': 5,
            Descripcion: 'Mango de fibra de vidrio reforzado',
          },
          {
            SKU: 'PIN-004',
            Nombre: 'Pintura Látex Interior 4L',
            Categoria: 'Pinturería',
            'Precio Venta': 28500,
            'Precio Costo': 19400,
            Stock: 12,
            'Stock Minimo': 3,
            Descripcion: 'Blanco mate lavable',
          },
        ];

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, mode === 'MENU' ? 'Carta QR' : 'Inventario');
  XLSX.writeFile(wb, mode === 'MENU' ? 'plantilla-carta-qr.xlsx' : 'plantilla-inventario.xlsx');
}
