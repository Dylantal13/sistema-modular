/**
 * Servicio de integración directa ARCA/AFIP — Factura Electrónica Argentina (WSAA + WSFEv1)
 *
 * Conexión 100% directa contra los Web Services oficiales de ARCA (sin intermediarios ni tokens pagos):
 *  - WSAA: firma CMS/PKCS#7 en memoria (node-forge) + caché de Token/Sign por ~11h
 *  - WSFEv1: FECompUltimoAutorizado + FECAESolicitar (Homologación y Producción)
 *
 * Soporta:
 *  - Factura A (1), Factura B (6), Factura C (11)
 *  - Nota de Crédito A (3), Nota de Crédito B (8), Nota de Crédito C (13) con CbtesAsoc
 *  - Alícuotas de IVA: 21%, 10.5%, 27% y 0% (exento) por producto
 *  - CondicionIVAReceptorId obligatorio (RG ARCA 5616)
 *  - Generación de URL de Código QR oficial (RG AFIP 4892)
 *
 * Modos de operación:
 *  ► SIMULACIÓN  — cuando no hay AfipConfig en DB para el tenant.
 *  ► REAL        — cuando existe AfipConfig con cert/key válidos.
 */

import forge from 'node-forge';

// ── Types ─────────────────────────────────────────────────────────────────

export type AfipInvoiceType = 'AFIP_A' | 'AFIP_B' | 'AFIP_C' | 'NC_A' | 'NC_B' | 'NC_C';

export interface AfipTenantConfig {
  cuit:        string;
  puntoVenta:  number;
  certContent: string;
  keyContent:  string;
  production:  boolean;
}

export interface AfipEmitResult {
  cae:           string;
  caeExpiry:     Date;
  invoiceNumber: number;
  invoiceType:   AfipInvoiceType;
  cbteType:      number;
}

export interface AfipAssociatedVoucher {
  tipo:   number;
  ptoVta: number;
  nro:    number;
}

export interface AfipTributo {
  /** 1 = Impuestos Nacionales (Perc. IVA), 2 = Impuestos Provinciales (Perc. IIBB), 3 = Municipales, 99 = Otros */
  id:      number;
  desc:    string;
  baseImp: number;
  alic:    number;
  importe: number;
}

export interface AfipEmitParams {
  saleId:                string;
  total:                 number | { toString(): string };
  invoiceType:           AfipInvoiceType;
  recipientCuit?:        string;
  recipientDocType?:     number;
  condicionIvaReceptor?: number;
  associatedVoucher?:    AfipAssociatedVoucher;
  config:                AfipTenantConfig | null;
  ivaBreakdown?:         Array<{ rate: number; baseAmount: number; taxAmount: number }>;
  tributos?:             AfipTributo[];
}

// ── WSAA Token Cache (evita error "ya posee un TA válido" y acelera emisión) ──

interface CachedWsaaToken {
  token:     string;
  sign:      string;
  expiresAt: number; // ms epoch
}

const wsaaTokenCache = new Map<string, CachedWsaaToken>();
const wsaaInFlight   = new Map<string, Promise<CachedWsaaToken>>();

// ── Helpers ───────────────────────────────────────────────────────────────

function parseAfipDate(dateStr: string): Date {
  const year  = parseInt(dateStr.substring(0, 4), 10);
  const month = parseInt(dateStr.substring(4, 6), 10) - 1;
  const day   = parseInt(dateStr.substring(6, 8), 10);
  return new Date(year, month, day);
}

function getArgentinaDateParts(date: Date = new Date()): { y: string; m: string; d: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value ?? String(date.getUTCFullYear());
  const m = parts.find((p) => p.type === 'month')?.value ?? String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = parts.find((p) => p.type === 'day')?.value ?? String(date.getUTCDate()).padStart(2, '0');
  return { y, m, d };
}

export function todayAfipInt(date: Date = new Date()): number {
  const { y, m, d } = getArgentinaDateParts(date);
  return parseInt(`${y}${m}${d}`, 10);
}

/** Valida formato y dígito verificador Módulo 11 de CUIT/CUIL argentino */
export function isValidArgentineCuit(raw: string): boolean {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length !== 11) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * weights[i];
  }
  const mod = 11 - (sum % 11);
  const expected = mod === 11 ? 0 : mod === 10 ? 9 : mod;
  return Number(digits[10]) === expected;
}

export function cbteTypeForInvoice(type: AfipInvoiceType): number {
  switch (type) {
    case 'AFIP_A': return 1;
    case 'AFIP_B': return 6;
    case 'AFIP_C': return 11;
    case 'NC_A':   return 3;
    case 'NC_B':   return 8;
    case 'NC_C':   return 13;
  }
}

export function creditNoteTypeFor(docType: string): AfipInvoiceType | null {
  if (docType === 'AFIP_A') return 'NC_A';
  if (docType === 'AFIP_B') return 'NC_B';
  if (docType === 'AFIP_C') return 'NC_C';
  return null;
}

function afipIvaId(rate: number): number {
  if (rate === 21) return 5;
  if (rate === 10.5) return 4;
  if (rate === 27) return 6;
  return 3;
}

function xmlEscape(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function xmlUnescape(s: string): string {
  return String(s ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractXmlTag(xml: string, tagName: string): string | null {
  const re = new RegExp(`<(?:[\\w-]+:)?${tagName}[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tagName}>`, 'i');
  const m = xml.match(re);
  return m ? m[1].trim() : null;
}

function extractAllXmlTags(xml: string, tagName: string): string[] {
  const re = new RegExp(`<(?:[\\w-]+:)?${tagName}[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${tagName}>`, 'gi');
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    out.push(m[1].trim());
  }
  return out;
}

/**
 * Construye la URL oficial del Código QR de ARCA/AFIP (RG 4892).
 */
export function buildAfipQrUrl(params: {
  cuit:          string | number;
  puntoVenta:    number;
  cbteType:      number;
  invoiceNumber: number;
  total:         number;
  date:          Date;
  cae:           string;
  recipientDocType?: number;
  recipientDoc?:     string | null;
}): string {
  const { y, m, d } = getArgentinaDateParts(params.date);

  const payload: Record<string, unknown> = {
    ver:      1,
    fecha:    `${y}-${m}-${d}`,
    cuit:     Number(String(params.cuit).replace(/\D/g, '')),
    ptoVta:   params.puntoVenta,
    tipoCmp:  params.cbteType,
    nroCmp:   params.invoiceNumber,
    importe:  Number(params.total.toFixed(2)),
    moneda:   'PES',
    ctz:      1,
    tipoCodAut: 'E',
    codAut:   Number(params.cae),
  };

  if (params.recipientDoc) {
    const cleanDoc = Number(params.recipientDoc.replace(/\D/g, ''));
    if (cleanDoc > 0) {
      payload.tipoDocRec = params.recipientDocType ?? (String(cleanDoc).length === 11 ? 80 : 96);
      payload.nroDocRec  = cleanDoc;
    }
  }

  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64');
  return `https://www.afip.gob.ar/fe/qr/?p=${encoded}`;
}

// ── Direct WSAA + WSFEv1 SOAP Client ──────────────────────────────────────

function wsaaEndpoint(production: boolean): string {
  return production
    ? 'https://wsaa.afip.gov.ar/ws/services/LoginCms'
    : 'https://wsaahomo.afip.gov.ar/ws/services/LoginCms';
}

function wsfeEndpoint(production: boolean): string {
  return production
    ? 'https://servicios1.afip.gov.ar/wsfev1/service.asmx'
    : 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx';
}

function formatIsoWithTzOffset(date: Date): string {
  // ISO-8601 en UTC (aceptado universalmente por WSAA)
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function buildSignedTraCms(certPem: string, keyPem: string, service = 'wsfe'): string {
  const now = Date.now();
  const uniqueId = Math.floor(now / 1000);
  const genTime  = formatIsoWithTzOffset(new Date(now - 10 * 60 * 1000));
  const expTime  = formatIsoWithTzOffset(new Date(now + 10 * 60 * 1000));

  const traXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<loginTicketRequest version="1.0">',
    '  <header>',
    `    <uniqueId>${uniqueId}</uniqueId>`,
    `    <generationTime>${genTime}</generationTime>`,
    `    <expirationTime>${expTime}</expirationTime>`,
    '  </header>',
    `  <service>${service}</service>`,
    '</loginTicketRequest>',
  ].join('\n');

  let cert: forge.pki.Certificate;
  let privateKey: forge.pki.PrivateKey;
  try {
    cert = forge.pki.certificateFromPem(certPem.trim());
  } catch {
    throw new Error('El certificado (.crt) no tiene un formato PEM válido.');
  }
  try {
    privateKey = forge.pki.privateKeyFromPem(keyPem.trim());
  } catch {
    throw new Error('La clave privada (.key) no tiene un formato PEM válido.');
  }

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(traXml, 'utf8');
  p7.addCertificate(cert);
  p7.addSigner({
    key: privateKey as forge.pki.rsa.PrivateKey,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date().toISOString() },
    ],
  });
  p7.sign();

  const derBytes = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return forge.util.encode64(derBytes);
}

async function soapPost(url: string, soapAction: string, bodyXml: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        SOAPAction: soapAction,
      },
      body: bodyXml,
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok && !text.includes('faultstring')) {
      throw new Error(`ARCA respondió HTTP ${res.status}`);
    }
    return text;
  } finally {
    clearTimeout(timeout);
  }
}

async function getWsaaToken(config: AfipTenantConfig, forceRefresh = false): Promise<CachedWsaaToken> {
  const cleanCuit = String(config.cuit).replace(/\D/g, '');
  const cacheKey = `${cleanCuit}:${config.production ? 'prod' : 'homo'}`;

  if (!forceRefresh) {
    const cached = wsaaTokenCache.get(cacheKey);
    // Reutilizar si faltan más de 5 minutos para expirar
    if (cached && cached.expiresAt - Date.now() > 5 * 60 * 1000) {
      return cached;
    }
    const inflight = wsaaInFlight.get(cacheKey);
    if (inflight) return inflight;
  }

  const task = (async (): Promise<CachedWsaaToken> => {
    const cmsBase64 = buildSignedTraCms(config.certContent, config.keyContent, 'wsfe');
    const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov">
  <soapenv:Header/>
  <soapenv:Body>
    <wsaa:loginCms>
      <wsaa:in0>${cmsBase64}</wsaa:in0>
    </wsaa:loginCms>
  </soapenv:Body>
</soapenv:Envelope>`;

    const respXml = await soapPost(wsaaEndpoint(config.production), '""', envelope);
    const fault = extractXmlTag(respXml, 'faultstring');
    if (fault) {
      throw new Error(`ARCA WSAA: ${xmlUnescape(fault)}`);
    }

    const encodedReturn = extractXmlTag(respXml, 'loginCmsReturn');
    if (!encodedReturn) {
      throw new Error('ARCA WSAA no devolvió credenciales válidas.');
    }

    const innerXml = xmlUnescape(encodedReturn);
    const token = extractXmlTag(innerXml, 'token');
    const sign  = extractXmlTag(innerXml, 'sign');
    const expStr = extractXmlTag(innerXml, 'expirationTime');
    if (!token || !sign) {
      throw new Error('Respuesta incompleta de ARCA WSAA (sin token/sign).');
    }

    const parsedExp = expStr ? Date.parse(expStr) : NaN;
    const expiresAt = Number.isFinite(parsedExp) ? parsedExp : Date.now() + 11 * 60 * 60 * 1000;
    const entry: CachedWsaaToken = { token, sign, expiresAt };
    wsaaTokenCache.set(cacheKey, entry);
    return entry;
  })();

  wsaaInFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    wsaaInFlight.delete(cacheKey);
  }
}

async function wsfeGetLastVoucher(
  config: AfipTenantConfig,
  auth: CachedWsaaToken,
  ptoVta: number,
  cbteTipo: number,
): Promise<number> {
  const cleanCuit = String(config.cuit).replace(/\D/g, '');
  const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">
  <soap:Body>
    <ar:FECompUltimoAutorizado>
      <ar:Auth>
        <ar:Token>${xmlEscape(auth.token)}</ar:Token>
        <ar:Sign>${xmlEscape(auth.sign)}</ar:Sign>
        <ar:Cuit>${cleanCuit}</ar:Cuit>
      </ar:Auth>
      <ar:PtoVta>${ptoVta}</ar:PtoVta>
      <ar:CbteTipo>${cbteTipo}</ar:CbteTipo>
    </ar:FECompUltimoAutorizado>
  </soap:Body>
</soap:Envelope>`;

  const respXml = await soapPost(
    wsfeEndpoint(config.production),
    '"http://ar.gov.afip.dif.FEV1/FECompUltimoAutorizado"',
    envelope,
  );

  const fault = extractXmlTag(respXml, 'faultstring');
  if (fault) throw new Error(`ARCA WSFE: ${xmlUnescape(fault)}`);

  const errors = extractAllXmlTags(respXml, 'Err').map((e) => extractXmlTag(e, 'Msg')).filter(Boolean);
  if (errors.length > 0) {
    throw new Error(`ARCA: ${errors.map((m) => xmlUnescape(m!)).join(' | ')}`);
  }

  const cbteNro = extractXmlTag(respXml, 'CbteNro');
  if (cbteNro === null) {
    throw new Error('ARCA no devolvió el último número de comprobante.');
  }
  return parseInt(cbteNro, 10) || 0;
}

// ── Mock emission ─────────────────────────────────────────────────────────

function mockEmission(type: AfipInvoiceType, saleId: string): AfipEmitResult {
  const cae = String(Math.floor(10000000000000 + Math.random() * 89999999999999));
  const caeExpiry = new Date();
  caeExpiry.setDate(caeExpiry.getDate() + 10);
  const invoiceNumber = Math.floor(Date.now() / 1000) % 100000 + 1;

  console.warn(`[AFIP] SIMULACIÓN — saleId=${saleId} tipo=${type} CAE=${cae}`);
  return { cae, caeExpiry, invoiceNumber, invoiceType: type, cbteType: cbteTypeForInvoice(type) };
}

// ── Real emission via direct WSAA + WSFEv1 ────────────────────────────────

async function realEmission(params: AfipEmitParams & { config: AfipTenantConfig }): Promise<AfipEmitResult> {
  const {
    config, total, invoiceType, recipientCuit, recipientDocType,
    condicionIvaReceptor, associatedVoucher, ivaBreakdown, tributos,
  } = params;

  const auth        = await getWsaaToken(config);
  const cbteType    = cbteTypeForInvoice(invoiceType);
  const ptovta      = config.puntoVenta;
  const lastVoucher = await wsfeGetLastVoucher(config, auth, ptovta, cbteType);
  const nextVoucher = lastVoucher + 1;
  const totalNum    = parseFloat(Number(total.toString()).toFixed(2));
  const cleanCuit   = String(config.cuit).replace(/\D/g, '');

  const isTypeA = invoiceType === 'AFIP_A' || invoiceType === 'NC_A';
  const isTypeB = invoiceType === 'AFIP_B' || invoiceType === 'NC_B';
  const discriminaIVA = isTypeA || isTypeB;

  const cleanDocNro = recipientCuit ? Number(recipientCuit.replace(/\D/g, '')) : 0;
  const docTipo = recipientDocType ?? (
    isTypeA ? 80 : (cleanDocNro > 0 ? (String(cleanDocNro).length === 11 ? 80 : 96) : 99)
  );
  const docNro = docTipo === 99 ? 0 : cleanDocNro;

  // RG ARCA 5616 — CondicionIVAReceptorId obligatorio (1=RI, 4=Exento, 5=Consumidor Final, 6=Monotributo)
  const condIvaRec = condicionIvaReceptor ?? (isTypeA ? 1 : 5);

  const validTributos = discriminaIVA && Array.isArray(tributos)
    ? tributos
        .filter((t) => Number.isFinite(t.importe) && t.importe > 0)
        .map((t) => ({
          id:      t.id,
          desc:    t.desc.slice(0, 80),
          baseImp: parseFloat(t.baseImp.toFixed(2)),
          alic:    parseFloat(t.alic.toFixed(2)),
          importe: parseFloat(t.importe.toFixed(2)),
        }))
    : [];
  let impTrib = parseFloat(validTributos.reduce((a, t) => a + t.importe, 0).toFixed(2));

  let impNeto = 0;
  let impIVA = 0;
  let impOpEx = 0;
  let ivaArray: Array<{ Id: number; BaseImp: number; Importe: number }> | undefined;

  if (discriminaIVA && ivaBreakdown && ivaBreakdown.length > 0) {
    ivaArray = [];
    for (const group of ivaBreakdown) {
      if (group.rate === 0) {
        impOpEx += group.baseAmount;
      } else {
        ivaArray.push({
          Id:      afipIvaId(group.rate),
          BaseImp: parseFloat(group.baseAmount.toFixed(2)),
          Importe: parseFloat(group.taxAmount.toFixed(2)),
        });
        impNeto += group.baseAmount;
        impIVA  += group.taxAmount;
      }
    }

    impNeto = parseFloat(impNeto.toFixed(2));
    impIVA  = parseFloat(impIVA.toFixed(2));
    impOpEx = parseFloat(impOpEx.toFixed(2));

    // Compensar diferencia de centavos por redondeo para cumplir ImpTotal == ImpNeto + ImpIVA + ImpOpEx + ImpTrib
    const diff = parseFloat((totalNum - (impNeto + impIVA + impOpEx + impTrib)).toFixed(2));
    if (diff !== 0) {
      if (validTributos.length > 0 && validTributos[0].importe + diff > 0) {
        validTributos[0].importe = parseFloat((validTributos[0].importe + diff).toFixed(2));
        impTrib = parseFloat((impTrib + diff).toFixed(2));
      } else if (ivaArray.length > 0) {
        impNeto = parseFloat((impNeto + diff).toFixed(2));
        ivaArray[0].BaseImp = parseFloat((ivaArray[0].BaseImp + diff).toFixed(2));
      } else {
        impOpEx = parseFloat((impOpEx + diff).toFixed(2));
      }
    }

    if (ivaArray.length === 0) {
      ivaArray = undefined;
    }
  } else if (discriminaIVA) {
    const netBase = parseFloat(((totalNum - impTrib) / 1.21).toFixed(2));
    impNeto = netBase;
    impIVA  = parseFloat((totalNum - impTrib - impNeto).toFixed(2));
    ivaArray = [{ Id: 5, BaseImp: impNeto, Importe: impIVA }];
  } else {
    // Factura C / NC C (Monotributo): no discrimina IVA ni tributos
    impNeto = totalNum;
    impIVA  = 0;
    impOpEx = 0;
    impTrib = 0;
    ivaArray = undefined;
  }

  const tributosXml = validTributos.length > 0
    ? `<ar:Tributos>${validTributos.map((t) => `
          <ar:Tributo>
            <ar:Id>${t.id}</ar:Id>
            <ar:Desc>${xmlEscape(t.desc)}</ar:Desc>
            <ar:BaseImp>${t.baseImp.toFixed(2)}</ar:BaseImp>
            <ar:Alic>${t.alic.toFixed(2)}</ar:Alic>
            <ar:Importe>${t.importe.toFixed(2)}</ar:Importe>
          </ar:Tributo>`).join('')}
        </ar:Tributos>`
    : '';

  const ivaXml = ivaArray && ivaArray.length > 0
    ? `<ar:Iva>${ivaArray.map((item) => `
          <ar:AlicIva>
            <ar:Id>${item.Id}</ar:Id>
            <ar:BaseImp>${item.BaseImp.toFixed(2)}</ar:BaseImp>
            <ar:Importe>${item.Importe.toFixed(2)}</ar:Importe>
          </ar:AlicIva>`).join('')}
        </ar:Iva>`
    : '';

  const cbtesAsocXml = associatedVoucher
    ? `<ar:CbtesAsoc>
          <ar:CbteAsoc>
            <ar:Tipo>${associatedVoucher.tipo}</ar:Tipo>
            <ar:PtoVta>${associatedVoucher.ptoVta}</ar:PtoVta>
            <ar:Nro>${associatedVoucher.nro}</ar:Nro>
          </ar:CbteAsoc>
        </ar:CbtesAsoc>`
    : '';

  const envelope = `<?xml version="1.0" encoding="UTF-8"?>
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">
  <soap:Body>
    <ar:FECAESolicitar>
      <ar:Auth>
        <ar:Token>${xmlEscape(auth.token)}</ar:Token>
        <ar:Sign>${xmlEscape(auth.sign)}</ar:Sign>
        <ar:Cuit>${cleanCuit}</ar:Cuit>
      </ar:Auth>
      <ar:FeCAEReq>
        <ar:FeCabReq>
          <ar:CantReg>1</ar:CantReg>
          <ar:PtoVta>${ptovta}</ar:PtoVta>
          <ar:CbteTipo>${cbteType}</ar:CbteTipo>
        </ar:FeCabReq>
        <ar:FeDetReq>
          <ar:FECAEDetRequest>
            <ar:Concepto>1</ar:Concepto>
            <ar:DocTipo>${docTipo}</ar:DocTipo>
            <ar:DocNro>${docNro}</ar:DocNro>
            <ar:CbteDesde>${nextVoucher}</ar:CbteDesde>
            <ar:CbteHasta>${nextVoucher}</ar:CbteHasta>
            <ar:CbteFch>${todayAfipInt()}</ar:CbteFch>
            <ar:ImpTotal>${totalNum.toFixed(2)}</ar:ImpTotal>
            <ar:ImpTotConc>0.00</ar:ImpTotConc>
            <ar:ImpNeto>${impNeto.toFixed(2)}</ar:ImpNeto>
            <ar:ImpOpEx>${impOpEx.toFixed(2)}</ar:ImpOpEx>
            <ar:ImpTrib>${impTrib.toFixed(2)}</ar:ImpTrib>
            <ar:ImpIVA>${impIVA.toFixed(2)}</ar:ImpIVA>
            <ar:MonId>PES</ar:MonId>
            <ar:MonCotiz>1</ar:MonCotiz>
            <ar:CondicionIVAReceptorId>${condIvaRec}</ar:CondicionIVAReceptorId>
            ${cbtesAsocXml}
            ${tributosXml}
            ${ivaXml}
          </ar:FECAEDetRequest>
        </ar:FeDetReq>
      </ar:FeCAEReq>
    </ar:FECAESolicitar>
  </soap:Body>
</soap:Envelope>`;

  const respXml = await soapPost(
    wsfeEndpoint(config.production),
    '"http://ar.gov.afip.dif.FEV1/FECAESolicitar"',
    envelope,
  );

  const fault = extractXmlTag(respXml, 'faultstring');
  if (fault) throw new Error(`ARCA WSFE: ${xmlUnescape(fault)}`);

  const resultado = extractXmlTag(respXml, 'Resultado');
  const cae       = extractXmlTag(respXml, 'CAE');
  const caeFchVto = extractXmlTag(respXml, 'CAEFchVto');

  if (resultado !== 'A' || !cae || !caeFchVto) {
    const obsMsgs = extractAllXmlTags(respXml, 'Obs')
      .map((o) => extractXmlTag(o, 'Msg'))
      .filter(Boolean);
    const errMsgs = extractAllXmlTags(respXml, 'Err')
      .map((e) => extractXmlTag(e, 'Msg'))
      .filter(Boolean);
    const allMsgs = [...errMsgs, ...obsMsgs].map((m) => xmlUnescape(m!));
    throw new Error(
      allMsgs.length > 0
        ? `ARCA rechazó el comprobante: ${allMsgs.join(' | ')}`
        : 'ARCA no autorizó el comprobante (sin CAE).',
    );
  }

  return {
    cae,
    caeExpiry:     parseAfipDate(caeFchVto),
    invoiceNumber: nextVoucher,
    invoiceType,
    cbteType,
  };
}

// ── Retry wrapper ─────────────────────────────────────────────────────────

async function realEmissionWithRetry(
  params: AfipEmitParams & { config: AfipTenantConfig },
  maxRetries = 3,
): Promise<AfipEmitResult> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await realEmission(params);
    } catch (err: any) {
      lastError = err;
      // Solo reintentar errores previos a la autorización (evita emitir doble CAE ante ETIMEDOUT/socket hang up)
      const isRetryable =
        err?.message?.includes('ECONNREFUSED') ||
        err?.message?.includes('ENOTFOUND') ||
        err?.message?.includes('502') ||
        err?.message?.includes('503');

      if (!isRetryable || attempt === maxRetries) throw lastError;

      const delay = Math.min(1000 * Math.pow(2, attempt), 8000);
      console.warn(`[AFIP] Reintento ${attempt + 1}/${maxRetries} en ${delay}ms...`);
      await new Promise((r) => setTimeout(r, delay));
    }
  }

  throw lastError;
}

// ── Public API ────────────────────────────────────────────────────────────

export async function emitirComprobante(params: AfipEmitParams): Promise<AfipEmitResult> {
  if (!params.config) {
    return mockEmission(params.invoiceType, params.saleId);
  }
  return realEmissionWithRetry({ ...params, config: params.config });
}

export async function validateAfipCredentials(config: AfipTenantConfig): Promise<{
  valid: boolean;
  lastVoucherA?: number;
  lastVoucherB?: number;
  lastVoucherC?: number;
  error?: string;
}> {
  try {
    const auth = await getWsaaToken(config, true);
    const [lastA, lastB, lastC] = await Promise.all([
      wsfeGetLastVoucher(config, auth, config.puntoVenta, 1).catch(() => undefined),
      wsfeGetLastVoucher(config, auth, config.puntoVenta, 6).catch(() => undefined),
      wsfeGetLastVoucher(config, auth, config.puntoVenta, 11).catch(() => undefined),
    ]);
    if (lastA === undefined && lastB === undefined && lastC === undefined) {
      throw new Error('No se pudo consultar el último comprobante en ARCA. Verificá que el Punto de Venta esté habilitado para Web Services.');
    }
    return { valid: true, lastVoucherA: lastA, lastVoucherB: lastB, lastVoucherC: lastC };
  } catch (err: any) {
    return { valid: false, error: err?.message || 'Error al validar credenciales con ARCA' };
  }
}

/**
 * Calcula el IVA de los items de una venta y devuelve el breakdown para AFIP.
 * Agrupa items por alícuota de IVA.
 */
export function calculateIvaBreakdown(items: Array<{
  subtotal: number;
  ivaRate?: string | null;
}>): Array<{ rate: number; baseAmount: number; taxAmount: number }> {
  const groups = new Map<number, { baseAmount: number; taxAmount: number }>();

  for (const item of items) {
    const rate = item.ivaRate === 'IVA_105' ? 10.5
      : item.ivaRate === 'IVA_27' ? 27
      : item.ivaRate === 'IVA_0' ? 0
      : 21;

    let base: number;
    let tax: number;

    if (rate === 0) {
      base = item.subtotal;
      tax = 0;
    } else {
      base = item.subtotal / (1 + rate / 100);
      tax = item.subtotal - base;
    }

    const existing = groups.get(rate) || { baseAmount: 0, taxAmount: 0 };
    groups.set(rate, {
      baseAmount: parseFloat((existing.baseAmount + base).toFixed(2)),
      taxAmount: parseFloat((existing.taxAmount + tax).toFixed(2)),
    });
  }

  return Array.from(groups.entries()).map(([rate, data]) => ({
    rate,
    baseAmount: data.baseAmount,
    taxAmount: data.taxAmount,
  }));
}

/** @deprecated Alias por compatibilidad */
export async function emitirFacturaC(sale: {
  id: string; total: number | { toString(): string };
}): Promise<AfipEmitResult> {
  return emitirComprobante({
    saleId:      sale.id,
    total:       sale.total,
    invoiceType: 'AFIP_C',
    config:      null,
  });
}
