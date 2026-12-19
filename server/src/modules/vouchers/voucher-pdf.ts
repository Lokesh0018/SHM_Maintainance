import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { VoucherDto } from '@businessos/shared';

/** server/assets/shm-logo.jpg, from src/modules/vouchers or dist/modules/vouchers alike. */
const LOGO = fileURLToPath(new URL('../../../assets/shm-logo.jpg', import.meta.url));

export interface VoucherCompany {
  displayName: string;
  legalName: string;
  addressLines: string[];
  contact: string | null;
  gstin: string | null;
}

const NAVY = '#0b1b33';
const DEEP = '#1d4f91';
const BLUE = '#1b6fd1';
const MUTED = '#5b6b82';
const LINE = '#9fb3cf';

const inr = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'UTC',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

/** The standard PDF fonts are WinAnsi only: replace the rupee sign and drop what they cannot draw. */
export function pdfText(s: string): string {
  return s
    .replace(/₹/g, 'Rs.')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\t\n\r\x20-\x7e\xa0-\xff]/g, '');
}

/**
 * A5 landscape payment voucher in the SHM style: logo and company header, a deep-blue title band,
 * the fields of the paper voucher on ruled lines, and signature lines.
 */
export function renderVoucherPdf(v: VoucherDto, company: VoucherCompany): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A5',
    layout: 'landscape',
    margin: 0,
    info: {
      Title: `Payment Voucher ${v.voucherNumber}`,
      Author: pdfText(company.legalName),
      Subject: pdfText(`Payment voucher for ${v.paidTo}`),
    },
  });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const W = doc.page.width;
  const H = doc.page.height;
  const M = 22;
  const innerX = M + 18;
  const innerW = W - 2 * innerX;

  // Frame
  doc
    .roundedRect(M, M, W - 2 * M, H - 2 * M, 10)
    .lineWidth(1.4)
    .strokeColor(DEEP)
    .stroke();

  // Header: logo + company
  let y = M + 14;
  if (existsSync(LOGO)) doc.image(LOGO, innerX, y, { width: 58, height: 58 });
  const textX = innerX + 70;
  doc
    .fillColor(NAVY)
    .font('Helvetica-Bold')
    .fontSize(17)
    .text(pdfText(company.displayName), textX, y + 4, { width: innerW - 70 });
  const sub = [
    company.legalName !== company.displayName ? company.legalName : null,
    ...company.addressLines,
    company.contact,
    company.gstin ? `GSTIN: ${company.gstin}` : null,
  ].filter((s): s is string => Boolean(s));
  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor(MUTED)
    .text(pdfText(sub.join('  |  ')), textX, y + 25, { width: innerW - 70, lineGap: 1 });
  y += 70;

  // Title band
  doc.rect(innerX, y, innerW, 26).fill(DEEP);
  doc
    .fillColor('#ffffff')
    .font('Helvetica-Bold')
    .fontSize(14)
    .text('PAYMENT VOUCHER', innerX, y + 7, {
      width: innerW,
      align: 'center',
      characterSpacing: 1.5,
    });
  y += 40;

  const labelW = 100;
  const ruled = (label: string, value: string, x: number, width: number, top: number): number => {
    const valueW = width - labelW;
    const text = pdfText(value);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(NAVY)
      .text(label, x, top + 3, { width: labelW });
    doc.font('Helvetica').fontSize(10.5).fillColor(NAVY);
    const h = Math.max(14, doc.heightOfString(text, { width: valueW - 4 }));
    doc.text(text, x + labelW + 2, top + 2, { width: valueW - 4 });
    doc
      .moveTo(x + labelW, top + h + 5)
      .lineTo(x + width, top + h + 5)
      .lineWidth(0.6)
      .strokeColor(LINE)
      .stroke();
    return top + h + 13;
  };

  // PV No. and Dated on one line, then the fields of the paper voucher.
  const half = (innerW - 30) / 2;
  const dated = date.format(new Date(`${v.voucherDate}T00:00:00Z`));
  y = Math.max(
    ruled('PV No.:', v.voucherNumber, innerX, half, y),
    ruled('Dated:', dated, innerX + half + 30, half, y),
  );
  y = ruled('Sum of Rupees:', `Rs. ${inr.format(Number(v.amount))} /-`, innerX, innerW, y);
  y = ruled('In Words:', v.amountInWords, innerX, innerW, y);
  y = ruled('Paid To:', v.paidTo, innerX, innerW, y);
  y = ruled('On Account of:', v.onAccountOf, innerX, innerW, y);

  // Signatures at the bottom
  const sigY = Math.max(y + 24, H - M - 58);
  const sigW = 150;
  const sign = (label: string, name: string | null, x: number) => {
    if (name) {
      doc
        .font('Helvetica')
        .fontSize(9.5)
        .fillColor(NAVY)
        .text(pdfText(name), x, sigY - 13, { width: sigW, align: 'center' });
    }
    doc
      .moveTo(x, sigY)
      .lineTo(x + sigW, sigY)
      .lineWidth(0.8)
      .strokeColor(NAVY)
      .stroke();
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(NAVY)
      .text(label, x, sigY + 5, { width: sigW, align: 'center' });
  };
  sign('Prepared By:', v.preparedBy, innerX + 10);
  sign('Received By:', v.receivedBy, innerX + innerW - sigW - 10);

  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor(BLUE)
    .text(`Computer-generated voucher  |  ${pdfText(company.displayName)}`, innerX, H - M - 16, {
      width: innerW,
      align: 'center',
    });

  doc.end();
  return done;
}
