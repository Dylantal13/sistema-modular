/**
 * Helper centralizado de lectura y escritura de archivos Excel (.xlsx) y CSV.
 * Reemplaza `xlsx` (SheetJS, con vulnerabilidades conocidas sin parche) por `exceljs`
 * cargado dinámicamente (lazy-load on-click para no engrosar el bundle inicial).
 */

export interface ExcelSheetInput {
  name: string;
  rows: Array<Record<string, unknown>>;
  colWidths?: number[];
}

function sanitizeSheetName(name: string): string {
  // Excel prohíbe []:*?/\ y limita a 31 caracteres
  const cleaned = name.replace(/[\[\]:*?/\\]/g, ' ').trim();
  return (cleaned || 'Hoja1').slice(0, 31);
}

/**
 * Genera un archivo .xlsx con una o más hojas y dispara la descarga en el navegador.
 */
export async function exportSheetsToExcel(sheets: ExcelSheetInput[], filename: string): Promise<void> {
  const ExcelJS = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();

  for (const spec of sheets) {
    const ws = wb.addWorksheet(sanitizeSheetName(spec.name));
    const rows = spec.rows ?? [];
    if (rows.length > 0) {
      const headers = Array.from(
        rows.reduce<Set<string>>((set, row) => {
          for (const key of Object.keys(row)) set.add(key);
          return set;
        }, new Set<string>()),
      );

      ws.columns = headers.map((header, idx) => ({
        header,
        key: header,
        width: spec.colWidths?.[idx] ?? Math.min(40, Math.max(12, header.length + 4)),
      }));

      for (const row of rows) {
        const record: Record<string, unknown> = {};
        for (const h of headers) {
          const val = row[h];
          record[h] = val === undefined || val === null ? '' : val;
        }
        ws.addRow(record);
      }

      // Estilo suave en encabezado
      const headerRow = ws.getRow(1);
      headerRow.font = { bold: true };
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Detecta si un buffer parece un archivo ZIP (formato .xlsx moderno).
 */
function isZipBuffer(buffer: ArrayBuffer): boolean {
  const view = new Uint8Array(buffer);
  return view.length >= 4 && view[0] === 0x50 && view[1] === 0x4b;
}

/**
 * Parser RFC-4180 liviano para CSV (soporta comas y punto y coma, comillas escapadas y BOM UTF-8).
 */
function parseCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  // Detectar delimitador mirando la primera línea fuera de comillas
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const semiCount = (firstLine.match(/;/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const tabCount = (firstLine.match(/\t/g) ?? []).length;
  const delimiter = tabCount > semiCount && tabCount > commaCount ? '\t' : semiCount > commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    if (row.some((c) => c !== '')) rows.push(row);
  }
  return rows;
}

function cellValueToString(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    // Fórmula evaluada de ExcelJS: { formula, result }
    if ('result' in obj && obj.result !== undefined && obj.result !== null) {
      return cellValueToString(obj.result);
    }
    // RichText de ExcelJS: { richText: [{ text }] }
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((part) => String((part as { text?: string })?.text ?? '')).join('').trim();
    }
    // Hyperlink de ExcelJS: { text, hyperlink }
    if (typeof obj.text === 'string') {
      return obj.text.trim();
    }
  }
  return String(val).trim();
}

/**
 * Lee todas las hojas de un .xlsx o .csv como matrices de strings (filas x columnas).
 */
export async function readSpreadsheetMatrices(
  buffer: ArrayBuffer,
  fallbackSheetName = 'Datos',
): Promise<Array<{ sheetName: string; rows: string[][] }>> {
  if (!isZipBuffer(buffer)) {
    const text = new TextDecoder('utf-8').decode(buffer);
    const rows = parseCsvMatrix(text);
    return rows.length > 0 ? [{ sheetName: fallbackSheetName, rows }] : [];
  }

  const ExcelJS = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);

  const sheets: Array<{ sheetName: string; rows: string[][] }> = [];
  wb.eachSheet((ws) => {
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const values = row.values as unknown[];
      // row.values en ExcelJS es 1-indexed (índice 0 es undefined)
      const cells = values.slice(1).map((v) => cellValueToString(v));
      if (cells.some((c) => c !== '')) {
        rows.push(cells);
      }
    });
    if (rows.length > 0) {
      sheets.push({ sheetName: ws.name, rows });
    }
  });
  return sheets;
}

/**
 * Lee la primera hoja de un .xlsx o .csv como array de objetos usando la fila 1 como encabezados.
 */
export async function readSpreadsheetObjects(
  buffer: ArrayBuffer,
): Promise<Array<Record<string, string>>> {
  const sheets = await readSpreadsheetMatrices(buffer);
  if (sheets.length === 0 || sheets[0].rows.length < 2) return [];
  const [headerRow, ...dataRows] = sheets[0].rows;
  return dataRows.map((cells) => {
    const obj: Record<string, string> = {};
    headerRow.forEach((h, idx) => {
      const key = h.trim();
      if (key) obj[key] = cells[idx] ?? '';
    });
    return obj;
  });
}
