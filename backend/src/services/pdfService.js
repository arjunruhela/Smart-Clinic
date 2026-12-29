const PDFDocument = require('pdfkit');

/* ------------------------------ shared helpers ----------------------------- */

const ACCENT = '#0f766e';
const DARK = '#0f172a';
const MUTED = '#475569';
const LINE = '#e2e8f0';

const ascii = (value) => String(value ?? '')
  .replace(/₹/g, 'Rs. ')
  .replace(/[\u2014\u2013]/g, '-')
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201c\u201d]/g, '"')
  .replace(/[^\x00-\xFF]/g, '');

const money = (value) => `Rs. ${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function localDate(instant, offsetMinutes = 330) {
  const d = new Date(new Date(instant || Date.now()).getTime() + offsetMinutes * 60000);
  return {
    d: d.getUTCDate(),
    m: d.getUTCMonth(),
    y: d.getUTCFullYear(),
    hh: d.getUTCHours(),
    mm: d.getUTCMinutes(),
    time: `${d.getUTCHours() % 12 || 12}:${String(d.getUTCMinutes()).padStart(2, '0')} ${d.getUTCHours() >= 12 ? 'PM' : 'AM'}`,
  };
}

function formatDate(instant, offsetMinutes = 330) {
  if (!instant) return '-';
  const p = localDate(instant, offsetMinutes);
  return `${p.d} ${MONTHS[p.m]} ${p.y}`;
}

function formatDateTime(instant, offsetMinutes = 330) {
  if (!instant) return '-';
  const p = localDate(instant, offsetMinutes);
  return `${p.d} ${MONTHS[p.m]} ${p.y}, ${p.time}`;
}

function formatDateString(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(String(dateStr))) return dateStr || '-';
  const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

function initialsOf(name = '') {
  const parts = String(name).replace(/^Dr\.?\s+/i, '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'SC';
  return ((parts[0][0] || '') + (parts[1]?.[0] || '')).toUpperCase();
}

function ageFromDob(dob, at = new Date()) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const ref = new Date(at);
  let age = ref.getUTCFullYear() - d.getUTCFullYear();
  const m = ref.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && ref.getUTCDate() < d.getUTCDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

const addressLines = (org = {}) => {
  const cityLine = [org.city, org.state].filter(Boolean).join(', ');
  return [
    org.address,
    [cityLine, org.pincode].filter(Boolean).join(' - '),
    [org.phone && `Phone: ${org.phone}`, org.email].filter(Boolean).join('  |  '),
    org.registrationNumber ? `Reg. No: ${org.registrationNumber}` : null,
  ].map(ascii).filter((line) => line && line.trim() && line !== ' -');
};

function newDoc(title) {
  return new PDFDocument({
    size: 'A4',
    margins: { top: 40, bottom: 40, left: 44, right: 44 },
    compress: false,
    bufferPages: true,
    info: { Producer: 'SmartClinic', Title: ascii(title) },
  });
}

function collect(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
}

const MAX_LOGO_BYTES = 1500000;

// Decodes only local, inline image data URLs (never remote URLs) after validating the declared
// MIME type against the file's magic bytes and enforcing a byte limit. Remote https logos remain
// supported in the browser UI via <img>, but the server never fetches them (no SSRF surface).
function decodeInlineLogo(url) {
  if (!url || typeof url !== 'string' || !url.startsWith('data:image/')) return null;
  const match = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=\s]+)$/i.exec(url);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const buf = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length || buf.length > MAX_LOGO_BYTES) return null;
  const isPng = buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  // Reject a mismatched declared type (e.g. SVG/HTML bytes labelled as PNG).
  if (mime === 'png' && !isPng) return null;
  if ((mime === 'jpg' || mime === 'jpeg') && !isJpeg) return null;
  return buf;
}

async function loadLogo(url) {
  try {
    return decodeInlineLogo(url);
  } catch {
    return null;
  }
}

/* --------------------------------- header --------------------------------- */

async function drawOrgHeader(doc, org, {
  title, rightLines = [], accent = ACCENT,
}) {
  const LEFT = doc.page.margins.left;
  const W = doc.page.width - LEFT - doc.page.margins.right;
  const logo = await loadLogo(org?.logoUrl);
  let textX = LEFT;
  let drewLogo = false;
  if (logo) {
    try {
      doc.image(logo, LEFT, 42, { fit: [50, 50] });
      drewLogo = true;
    } catch {
      drewLogo = false;
    }
  }
  if (!drewLogo) {
    doc.save();
    doc.roundedRect(LEFT, 42, 46, 46, 10).fill(accent);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(16)
      .text(initialsOf(org?.name), LEFT, 56, { width: 46, align: 'center' });
    doc.restore();
  }
  textX = LEFT + 60;

  const leftWidth = W - 60 - 170;
  doc.fillColor(DARK).font('Helvetica-Bold').fontSize(16)
    .text(ascii(org?.name || 'SmartClinic'), textX, 42, { width: leftWidth, lineBreak: true });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
  let y = doc.y + 2;
  for (const line of addressLines(org).slice(0, 4)) {
    doc.text(line, textX, y, { width: leftWidth });
    y = doc.y + 1;
  }

  doc.font('Helvetica-Bold').fontSize(19).fillColor(accent)
    .text(ascii(title), LEFT, 42, { width: W, align: 'right' });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
  let ry = 67;
  for (const line of rightLines) {
    doc.text(ascii(line), LEFT, ry, { width: W, align: 'right' });
    ry = doc.y + 1;
  }

  const bottom = Math.max(y, ry) + 8;
  doc.moveTo(LEFT, bottom).lineTo(LEFT + W, bottom).lineWidth(1.3).strokeColor(accent).stroke();
  doc.fillColor(DARK);
  return bottom + 14;
}

/* ------------------------------- card / text ------------------------------- */

function ensureSpace(doc, y, needed, top = 52) {
  const limit = doc.page.height - doc.page.margins.bottom - 14;
  if (y + needed <= limit) return y;
  doc.addPage();
  return top;
}

function sectionLabel(doc, text, x, y) {
  doc.save();
  doc.rect(x, y + 1, 3, 10).fill(ACCENT);
  doc.restore();
  doc.font('Helvetica-Bold').fontSize(9).fillColor(ACCENT)
    .text(ascii(text).toUpperCase(), x + 8, y, { width: 400, characterSpacing: 0.6 });
  return y + 17;
}

function kv(doc, label, value, x, y, width) {
  doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(ascii(label).toUpperCase(), x, y, { width });
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(DARK).text(ascii(value || '-'), x, y + 11, { width });
  return doc.y;
}

function paragraph(doc, text, x, y, width, { size = 9, color = DARK, font = 'Helvetica', lineGap = 2 } = {}) {
  doc.font(font).fontSize(size).fillColor(color);
  const height = doc.heightOfString(ascii(text || '-'), { width, lineGap });
  y = ensureSpace(doc, y, height + 4);
  doc.text(ascii(text || '-'), x, y, { width, lineGap });
  return doc.y + 4;
}

function drawInfoCard(doc, x, y, width, height) {
  doc.save();
  doc.roundedRect(x, y, width, height, 8).fill('#f8fafc');
  doc.roundedRect(x, y, width, height, 8).lineWidth(0.6).strokeColor(LINE).stroke();
  doc.restore();
}

/* ---------------------------------- table --------------------------------- */

function drawTable(doc, {
  x, y, columns, rows, fontSize = 8.5, headerBg = '#f1f5f9',
}) {
  const width = columns.reduce((sum, col) => sum + col.width, 0);
  const drawRow = (cells, { header = false, shade = false } = {}) => {
    doc.font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
    const heights = cells.map((cell, index) => doc.heightOfString(ascii(cell ?? ''), {
      width: columns[index].width - 8,
    }));
    const rowHeight = Math.max(...heights, 10) + 10;
    const limit = doc.page.height - doc.page.margins.bottom - 16;
    if (y + rowHeight > limit) {
      doc.addPage();
      y = 52;
      if (!header) {
        // Repeat the header row on the new page.
        y = drawRow(columns.map((col) => col.label), { header: true });
      }
    }
    if (header) {
      doc.save();
      doc.rect(x, y, width, rowHeight).fill(headerBg);
      doc.restore();
    } else if (shade) {
      doc.save();
      doc.rect(x, y, width, rowHeight).fill('#fbfcfd');
      doc.restore();
    }
    doc.fillColor(header ? MUTED : DARK).font(header ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
    let cx = x;
    cells.forEach((cell, index) => {
      const col = columns[index];
      doc.text(ascii(cell ?? ''), cx + 4, y + 5, {
        width: col.width - 8,
        align: col.align || 'left',
        lineBreak: true,
      });
      cx += col.width;
    });
    doc.moveTo(x, y + rowHeight).lineTo(x + width, y + rowHeight).lineWidth(0.5).strokeColor(LINE).stroke();
    return y + rowHeight;
  };

  y = drawRow(columns.map((col) => col.label), { header: true });
  rows.forEach((cells, index) => {
    y = drawRow(cells, { shade: index % 2 === 1 });
  });
  return y;
}

/* --------------------------------- footer --------------------------------- */

function stampFooters(doc, leftText) {
  const range = doc.bufferedPageRange();
  const total = range.count;
  for (let i = 0; i < total; i += 1) {
    doc.switchToPage(range.start + i);
    const LEFT = doc.page.margins.left;
    const W = doc.page.width - LEFT - doc.page.margins.right;
    const y = doc.page.height - 34;
    doc.font('Helvetica').fontSize(7.5).fillColor('#94a3b8')
      .text(ascii(leftText), LEFT, y, { width: W - 70, align: 'left', lineBreak: false });
    doc.text(`Page ${i + 1} of ${total}`, LEFT, y, { width: W, align: 'right', lineBreak: false });
  }
}

function initialsFor(name) {
  return initialsOf(name);
}

/* ------------------------------ prescription ------------------------------ */

async function buildPrescriptionPdf(prescription) {
  const p = prescription;
  const offset = p.clinic?.utcOffsetMinutes ?? 330;
  const clinicSnap = p.clinicSnapshot || {};
  const org = {
    name: clinicSnap.name || p.clinic?.name || 'SmartClinic',
    type: clinicSnap.type || p.clinic?.type,
    address: clinicSnap.address || p.clinic?.address,
    city: clinicSnap.city || p.clinic?.city,
    state: clinicSnap.state || p.clinic?.state,
    pincode: clinicSnap.pincode || p.clinic?.pincode,
    phone: clinicSnap.phone || p.clinic?.phone,
    email: clinicSnap.email || p.clinic?.email,
    logoUrl: clinicSnap.logoUrl || p.clinic?.logoUrl,
  };
  const doctorSnap = p.doctorSnapshot || {};
  const doctorName = doctorSnap.name || p.doctor?.user?.name || 'Doctor';
  const qualifications = doctorSnap.qualifications || p.doctor?.qualifications;
  const registrationNo = doctorSnap.registrationNo || p.doctor?.registrationNo;
  const specialization = doctorSnap.specialization || p.doctor?.specialization;
  const patient = p.patient || {};
  const patientName = patient.name || 'Patient';
  const dob = patient.patientProfile?.dateOfBirth;
  const age = p.ageYears ?? ageFromDob(dob, p.issuedAt || p.createdAt);
  const gender = p.gender || patient.patientProfile?.gender;
  const version = p.version || 1;
  const issuedAt = p.issuedAt || p.createdAt;
  const idText = String(p._id || '').slice(-6).toUpperCase();

  const doc = newDoc(`Prescription ${patientName}`);
  const LEFT = doc.page.margins.left;
  const W = doc.page.width - LEFT - doc.page.margins.right;
  const buffer = collect(doc);

  let y = await drawOrgHeader(doc, org, {
    title: 'PRESCRIPTION',
    rightLines: [
      `Prescription No: RX-${idText}`,
      `Date: ${formatDateTime(issuedAt, offset)}`,
      ...(version > 1 ? [`Revision: ${version}`] : []),
    ],
  });

  if (p.status === 'revoked') {
    const reason = p.revokedReason ? ` - ${p.revokedReason}` : '';
    const text = `REVOKED PRESCRIPTION${reason}`;
    doc.font('Helvetica-Bold').fontSize(9);
    const h = doc.heightOfString(ascii(text), { width: W - 20 }) + 12;
    y = ensureSpace(doc, y, h + 10);
    doc.save();
    doc.roundedRect(LEFT, y, W, h, 6).fill('#fee2e2');
    doc.roundedRect(LEFT, y, W, h, 6).lineWidth(0.8).strokeColor('#fca5a5').stroke();
    doc.fillColor('#b91c1c').font('Helvetica-Bold').fontSize(9).text(ascii(text), LEFT + 10, y + 6, { width: W - 20 });
    doc.restore();
    y += h + 12;
  }

  // Doctor + patient card
  const cardH = 86;
  y = ensureSpace(doc, y, cardH + 14);
  drawInfoCard(doc, LEFT, y, W, cardH);
  const colX2 = LEFT + W / 2 + 8;
  const colW = W / 2 - 18;
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(ACCENT).text('PRESCRIBING DOCTOR', LEFT + 12, y + 10, { width: colW });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(DARK).text(ascii(doctorName), LEFT + 12, y + 22, { width: colW });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
  let ly = y + 37;
  for (const line of [
    specialization,
    qualifications,
    registrationNo ? `Reg. No: ${registrationNo}` : null,
    [org.name, org.type ? `(${org.type.replace(/_/g, ' ')})` : null].filter(Boolean).join(' '),
  ].filter(Boolean)) {
    doc.text(ascii(line), LEFT + 12, ly, { width: colW });
    ly = doc.y + 1;
  }

  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(ACCENT).text('PATIENT', colX2, y + 10, { width: colW });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(DARK).text(ascii(patientName), colX2, y + 22, { width: colW });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
  let ry = y + 37;
  for (const line of [
    [age != null ? `${age} years` : null, gender ? String(gender).replace(/^./, (c) => c.toUpperCase()) : null].filter(Boolean).join('  |  ') || 'Age / gender not recorded',
    patient.phone ? `Phone: ${patient.phone}` : null,
    p.appointment ? `Appointment ID: ${String(p.appointment._id || p.appointment).slice(-8).toUpperCase()}` : null,
  ].filter(Boolean)) {
    doc.text(ascii(line), colX2, ry, { width: colW });
    ry = doc.y + 1;
  }
  y += cardH + 14;

  // Diagnosis / symptoms
  if (p.diagnosis || p.symptoms) {
    y = ensureSpace(doc, y, 44);
    if (p.diagnosis && p.symptoms) {
      const half = (W - 14) / 2;
      const leftText = ascii(p.diagnosis);
      const rightText = ascii(p.symptoms);
      doc.font('Helvetica').fontSize(9);
      const h = Math.max(doc.heightOfString(leftText, { width: half - 20, lineGap: 2 }), doc.heightOfString(rightText, { width: half - 20, lineGap: 2 })) + 42;
      y = ensureSpace(doc, y, h + 8);
      drawInfoCard(doc, LEFT, y, half, h);
      drawInfoCard(doc, LEFT + half + 14, y, half, h);
      sectionLabel(doc, 'Diagnosis', LEFT + 10, y + 10);
      paragraph(doc, p.diagnosis, LEFT + 10, y + 28, half - 20);
      sectionLabel(doc, 'Symptoms', LEFT + half + 24, y + 10);
      paragraph(doc, p.symptoms, LEFT + half + 24, y + 28, half - 20);
      y += h + 12;
    } else {
      y = sectionLabel(doc, p.diagnosis ? 'Diagnosis' : 'Symptoms', LEFT, y);
      y = paragraph(doc, p.diagnosis || p.symptoms, LEFT, y, W);
      y += 6;
    }
  }

  // Medicines
  y = ensureSpace(doc, y, 70);
  y = sectionLabel(doc, 'Medicines', LEFT, y);
  const medRows = (p.medicines || []).map((m, index) => [
    String(index + 1), m.name, m.dosage, m.frequency, `${m.durationDays} days`, m.instructions || '-',
  ]);
  const widths = [24, 142, 82, 96, 58, W - 24 - 142 - 82 - 96 - 58];
  y = drawTable(doc, {
    x: LEFT,
    y,
    columns: [
      { label: '#', width: widths[0] },
      { label: 'Medicine', width: widths[1] },
      { label: 'Dosage', width: widths[2] },
      { label: 'Frequency', width: widths[3] },
      { label: 'Duration', width: widths[4] },
      { label: 'Instructions', width: widths[5] },
    ],
    rows: medRows,
  });
  y += 14;

  // Advice
  if (p.advice) {
    y = ensureSpace(doc, y, 52);
    y = sectionLabel(doc, 'Advice', LEFT, y);
    y = paragraph(doc, p.advice, LEFT, y, W);
    y += 6;
  }

  // Follow-up
  if (p.followUpDate) {
    y = ensureSpace(doc, y, 30);
    doc.save();
    doc.roundedRect(LEFT, y, W, 26, 6).fill('#f0fdfa');
    doc.restore();
    doc.font('Helvetica-Bold').fontSize(9).fillColor(ACCENT)
      .text(`Follow-up date: ${formatDateString(p.followUpDate)}`, LEFT + 12, y + 8, { width: W - 24 });
    y += 38;
  }

  // Signature
  y = ensureSpace(doc, y, 74);
  y = Math.max(y + 10, doc.page.height - 160);
  if (y + 62 > doc.page.height - 44) {
    doc.addPage();
    y = 80;
  }
  const sigX = LEFT + W - 190;
  doc.moveTo(sigX, y + 34).lineTo(LEFT + W, y + 34).lineWidth(0.8).strokeColor('#94a3b8').stroke();
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(DARK).text(ascii(doctorName), sigX, y + 40, { width: 190, align: 'right' });
  doc.font('Helvetica').fontSize(8).fillColor(MUTED)
    .text(ascii([qualifications, registrationNo ? `Reg. No: ${registrationNo}` : null].filter(Boolean).join(' | ') || 'Doctor\'s signature'), sigX, y + 54, { width: 190, align: 'right' });
  doc.font('Helvetica').fontSize(7.5).fillColor('#94a3b8')
    .text('This prescription is valid only when issued through SmartClinic.', LEFT, y + 42, { width: W - 210 });

  stampFooters(doc, `Prescription RX-${idText} generated electronically by SmartClinic`);
  doc.end();
  return buffer;
}

/* --------------------------------- invoice -------------------------------- */

const INVOICE_STATUS_LABEL = {
  pending: 'Pending', partially_paid: 'Partially paid', paid: 'Paid', failed: 'Failed', refunded: 'Refunded',
};
const INVOICE_STATUS_COLOR = {
  pending: '#1d4ed8', partially_paid: '#b45309', paid: '#15803d', failed: '#be123c', refunded: '#475569',
};
const PAYMENT_STATUS_LABEL = { pending: 'Pending', success: 'Success', failed: 'Failed', refunded: 'Refunded' };

async function buildInvoicePdf(invoice) {
  const inv = invoice;
  const clinic = inv.clinic || {};
  const offset = clinic.utcOffsetMinutes ?? 330;
  const patient = inv.patient || {};
  const doctor = inv.doctor || {};
  const doctorName = doctor.user?.name || 'Doctor';
  const payments = inv.payments || [];
  const status = inv.status || 'pending';

  const doc = newDoc(`Invoice ${inv.invoiceNo}`);
  const LEFT = doc.page.margins.left;
  const W = doc.page.width - LEFT - doc.page.margins.right;
  const buffer = collect(doc);

  let y = await drawOrgHeader(doc, clinic, {
    title: 'INVOICE',
    rightLines: [
      `Invoice No: ${inv.invoiceNo}`,
      `Issued: ${formatDateTime(inv.issuedAt || inv.createdAt, offset)}`,
      ...(inv.dueDate ? [`Due: ${formatDate(inv.dueDate, offset)}`] : []),
    ],
  });

  // Status pill
  doc.font('Helvetica-Bold').fontSize(9.5);
  const statusLabel = `Status: ${INVOICE_STATUS_LABEL[status] || status}`;
  const pillW = doc.widthOfString(statusLabel) + 22;
  doc.save();
  doc.roundedRect(LEFT, y, pillW, 22, 11).fill('#f1f5f9');
  doc.restore();
  doc.fillColor(INVOICE_STATUS_COLOR[status] || DARK).font('Helvetica-Bold').fontSize(9.5)
    .text(statusLabel, LEFT + 11, y + 6, { width: pillW, lineBreak: false });
  if (inv.finalized) {
    doc.font('Helvetica').fontSize(8).fillColor(MUTED)
      .text(`Finalized: ${formatDateTime(inv.finalizedAt || inv.issuedAt, offset)}`, LEFT + pillW + 12, y + 6, { width: W - pillW - 12, lineBreak: false });
  } else {
    doc.font('Helvetica').fontSize(8).fillColor(MUTED)
      .text('DRAFT - not yet finalized', LEFT + pillW + 12, y + 6, { width: W - pillW - 12, lineBreak: false });
  }
  y += 34;

  // Bill-to and appointment card
  const cardH = 92;
  y = ensureSpace(doc, y, cardH + 12);
  drawInfoCard(doc, LEFT, y, W, cardH);
  const colX2 = LEFT + W / 2 + 8;
  const colW = W / 2 - 18;
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(ACCENT).text('BILLED TO', LEFT + 12, y + 10, { width: colW });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(DARK).text(ascii(patient.name || 'Patient'), LEFT + 12, y + 22, { width: colW });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
  let ly = y + 37;
  for (const line of [
    `Patient ID: ${String(patient._id || inv.patient || '').slice(-8).toUpperCase() || '-'}`,
    patient.phone ? `Phone: ${patient.phone}` : null,
    patient.email ? `Email: ${patient.email}` : null,
  ].filter(Boolean)) {
    doc.text(ascii(line), LEFT + 12, ly, { width: colW });
    ly = doc.y + 1;
  }
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor(ACCENT).text('DOCTOR & APPOINTMENT', colX2, y + 10, { width: colW });
  doc.font('Helvetica-Bold').fontSize(11).fillColor(DARK).text(ascii(doctorName), colX2, y + 22, { width: colW });
  doc.font('Helvetica').fontSize(8.5).fillColor(MUTED);
  let ry = y + 37;
  const appointmentId = inv.appointment?._id || inv.appointment;
  for (const line of [
    specializationLine(doctor),
    appointmentId ? `Appointment ID: ${String(appointmentId).slice(-8).toUpperCase()}` : 'Walk-in / no linked appointment',
    inv.appointment?.startAt ? `Visit: ${formatDateTime(inv.appointment.startAt, offset)}` : null,
  ].filter(Boolean)) {
    doc.text(ascii(line), colX2, ry, { width: colW });
    ry = doc.y + 1;
  }
  y += cardH + 14;

  // Items table
  y = sectionLabel(doc, 'Charges', LEFT, y);
  const kindLabel = {
    consultation: 'Consultation', service: 'Service', medicine: 'Medicine', diagnostic: 'Diagnostic', other: 'Other',
  };
  const itemRows = (inv.items || []).map((item, index) => [
    String(index + 1),
    item.description,
    kindLabel[item.kind] || 'Other',
    String(item.quantity),
    money(item.unitPrice),
    money(item.amount),
  ]);
  y = drawTable(doc, {
    x: LEFT,
    y,
    columns: [
      { label: '#', width: 24 },
      { label: 'Description', width: W - 24 - 74 - 40 - 88 - 92 },
      { label: 'Type', width: 74 },
      { label: 'Qty', width: 40, align: 'right' },
      { label: 'Unit price', width: 88, align: 'right' },
      { label: 'Amount', width: 92, align: 'right' },
    ],
    rows: itemRows,
  });
  y += 12;

  // Totals box
  const boxW = 236;
  const boxX = LEFT + W - boxW;
  const rows = [
    ['Subtotal', money(inv.subtotal)],
    ...(inv.discountAmount > 0 ? [[`Discount${inv.discountType === 'percent' ? ` (${inv.discountValue}%)` : ''}`, `- ${money(inv.discountAmount)}`]] : []),
    ['Taxable amount', money(inv.subtotal - inv.discountAmount)],
    [`Tax (${inv.taxRate || 0}%)`, money(inv.taxAmount)],
    ['Total payable', money(inv.total)],
    ['Amount paid', `- ${money(inv.amountPaid)}`],
    ['Balance due', money(inv.balanceDue)],
  ];
  const boxH = rows.length * 17 + 14;
  y = ensureSpace(doc, y, boxH + 10);
  doc.save();
  doc.roundedRect(boxX, y, boxW, boxH, 8).fill('#f8fafc');
  doc.roundedRect(boxX, y, boxW, boxH, 8).lineWidth(0.6).strokeColor(LINE).stroke();
  doc.restore();
  let ty = y + 9;
  rows.forEach(([label, value], index) => {
    const isTotal = label === 'Total payable';
    const isBalance = label === 'Balance due';
    doc.font(isTotal || isBalance ? 'Helvetica-Bold' : 'Helvetica').fontSize(isTotal || isBalance ? 10 : 9)
      .fillColor(isBalance && inv.balanceDue > 0 ? '#be123c' : (isTotal ? DARK : MUTED))
      .text(ascii(label), boxX + 12, ty, { width: boxW - 112, lineBreak: false });
    doc.font(isTotal || isBalance ? 'Helvetica-Bold' : 'Helvetica').fontSize(isTotal || isBalance ? 10 : 9)
      .fillColor(isBalance && inv.balanceDue > 0 ? '#be123c' : DARK)
      .text(ascii(value), boxX + boxW - 122, ty, { width: 110, align: 'right', lineBreak: false });
    ty += 17;
    if (index === rows.length - 3) {
      doc.moveTo(boxX + 10, ty - 3).lineTo(boxX + boxW - 10, ty - 3).lineWidth(0.5).strokeColor(LINE).stroke();
    }
  });
  y += boxH + 14;

  // Notes on the left of the totals box
  if (inv.notes) {
    const noteY = y - boxH - 14;
    paragraph(doc, `Notes: ${inv.notes}`, LEFT, noteY, W - boxW - 20, { size: 8.5, color: MUTED });
  }

  // Payment history
  if (payments.length) {
    y = ensureSpace(doc, y, 80);
    y = sectionLabel(doc, 'Payment history', LEFT, y);
    const payRows = payments.map((pm) => [
      formatDateTime(pm.paidAt || pm.createdAt, offset),
      String(pm.method || '-').toUpperCase(),
      pm.provider === 'razorpay'
        ? [pm.razorpayPaymentId || pm.razorpayOrderId].filter(Boolean).join(' / ') || 'Razorpay'
        : (pm.provider === 'cash' ? 'Cash at facility' : (pm.notes || 'Manual')),
      money(pm.amount),
      PAYMENT_STATUS_LABEL[pm.status] || pm.status,
    ]);
    y = drawTable(doc, {
      x: LEFT,
      y,
      columns: [
        { label: 'Date', width: 122 },
        { label: 'Method', width: 66 },
        { label: 'Reference', width: W - 122 - 66 - 84 - 70 },
        { label: 'Amount', width: 84, align: 'right' },
        { label: 'Status', width: 70 },
      ],
      rows: payRows,
    });
    y += 12;
  }

  if (inv.refundReason || status === 'refunded') {
    y = ensureSpace(doc, y, 34);
    doc.save();
    doc.roundedRect(LEFT, y, W, 28, 6).fill('#f1f5f9');
    doc.restore();
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(DARK)
      .text(ascii(`Refunded${inv.refundedAt ? ` on ${formatDateTime(inv.refundedAt, offset)}` : ''}${inv.refundReason ? ` - ${inv.refundReason}` : ''}`), LEFT + 10, y + 8, { width: W - 20 });
    y += 36;
  }

  doc.font('Helvetica').fontSize(8).fillColor(MUTED)
    .text('This is a computer-generated invoice. Please retain it for your records.', LEFT, Math.max(y + 6, doc.page.height - 90), { width: W });

  stampFooters(doc, `Invoice ${inv.invoiceNo} - ${clinic.name || 'SmartClinic'}`);
  doc.end();
  return buffer;
}

function specializationLine(doctor) {
  return [doctor.specialization, doctor.qualifications].filter(Boolean).join(' | ');
}

module.exports = {
  buildPrescriptionPdf,
  buildInvoicePdf,
  money,
  ascii,
  formatDate,
  formatDateTime,
  initialsFor,
  decodeInlineLogo,
};
