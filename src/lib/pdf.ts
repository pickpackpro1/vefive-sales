import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { Lead, Quote, QuoteLine, Settings } from './types'
import { QUOTE_TYPE_LABEL, VEHICLE_LABEL } from './constants'
import { moneyExact, shortDate } from './format'

const BLUE: [number, number, number] = [11, 60, 122]
const ORANGE: [number, number, number] = [244, 123, 32]
const SLATE: [number, number, number] = [71, 85, 105]

/**
 * Builds the customer-facing quotation PDF and triggers a download.
 * Everything is drawn client-side — there is no server in this app.
 */
export function generateQuotePdf(
  quote: Quote,
  lines: QuoteLine[],
  lead: Lead,
  settings: Settings,
  preparedBy: string,
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const pageW = doc.internal.pageSize.getWidth()
  const M = 40

  // ---- header band -------------------------------------------------
  doc.setFillColor(...BLUE)
  doc.rect(0, 0, pageW, 88, 'F')
  doc.setFillColor(...ORANGE)
  doc.rect(0, 88, pageW, 5, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(22)
  doc.text(settings.company_name || 'Vefive Transport', M, 42)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const contactBits = [settings.company_address, settings.company_phone, settings.company_email]
    .filter(Boolean)
    .join('  ·  ')
  if (contactBits) doc.text(contactBits, M, 60)
  if (settings.vat_number) doc.text(`VAT ${settings.vat_number}`, M, 73)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('QUOTATION', pageW - M, 42, { align: 'right' })
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.text(quote.quote_ref, pageW - M, 60, { align: 'right' })

  // ---- meta panels -------------------------------------------------
  let y = 125
  doc.setTextColor(...SLATE)
  doc.setFontSize(8)
  doc.setFont('helvetica', 'bold')
  doc.text('QUOTATION FOR', M, y)
  doc.text('DETAILS', pageW / 2 + 20, y)

  y += 14
  doc.setTextColor(20, 20, 20)
  doc.setFontSize(10)
  doc.text(lead.company_name, M, y)

  const rightRows: [string, string][] = [
    ['Date', shortDate(quote.sent_at ?? quote.created_at)],
    ['Valid until', shortDate(quote.valid_until)],
    ['Basis', QUOTE_TYPE_LABEL[quote.type]],
    ['Prepared by', preparedBy],
  ]

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  const leftLines = [
    lead.contact_name && `${lead.contact_name}${lead.contact_title ? `, ${lead.contact_title}` : ''}`,
    lead.address,
    [lead.city, lead.postcode].filter(Boolean).join(' '),
    lead.phone,
    lead.email,
  ].filter(Boolean) as string[]

  let ly = y + 14
  for (const line of leftLines) { doc.text(line, M, ly); ly += 12 }

  let ry = y
  for (const [label, value] of rightRows) {
    doc.setTextColor(...SLATE)
    doc.text(`${label}:`, pageW / 2 + 20, ry)
    doc.setTextColor(20, 20, 20)
    doc.text(value, pageW - M, ry, { align: 'right' })
    ry += 14
  }

  // ---- rate table --------------------------------------------------
  const startY = Math.max(ly, ry) + 18
  const showLanes = quote.type !== 'day_rate'

  const head = showLanes
    ? [['Description', 'From', 'To', 'Vehicle', 'Rate', 'Qty', 'Total']]
    : [['Description', 'Vehicle', 'Day rate', 'Days', 'Total']]

  const body = lines.map((l) =>
    showLanes
      ? [
          l.description ?? '—',
          l.lane_from ?? '—',
          l.lane_to ?? '—',
          l.vehicle ? VEHICLE_LABEL[l.vehicle] : '—',
          moneyExact(l.rate),
          String(l.quantity),
          moneyExact(l.line_total),
        ]
      : [
          l.description ?? '—',
          l.vehicle ? VEHICLE_LABEL[l.vehicle] : '—',
          moneyExact(l.rate),
          String(l.quantity),
          moneyExact(l.line_total),
        ],
  )

  autoTable(doc, {
    startY,
    head,
    body,
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 6, lineColor: [226, 232, 240] },
    headStyles: { fillColor: BLUE, textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: showLanes
      ? { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right', fontStyle: 'bold' } }
      : { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right', fontStyle: 'bold' } },
    margin: { left: M, right: M },
  })

  // ---- totals ------------------------------------------------------
  // @ts-expect-error autoTable stashes the final cursor on the doc instance
  let ty: number = (doc.lastAutoTable?.finalY ?? startY) + 22
  const net = Number(quote.total_value ?? 0)
  const vat = net * (Number(settings.vat_rate ?? 20) / 100)

  const totals: [string, string, boolean][] = [
    ['Net total', moneyExact(net), false],
    [`VAT @ ${Number(settings.vat_rate ?? 20).toFixed(0)}%`, moneyExact(vat), false],
    ['Total', moneyExact(net + vat), true],
  ]

  for (const [label, value, bold] of totals) {
    if (bold) {
      doc.setFillColor(...BLUE)
      doc.rect(pageW - M - 220, ty - 13, 220, 24, 'F')
      doc.setTextColor(255, 255, 255)
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(11)
    } else {
      doc.setTextColor(...SLATE)
      doc.setFont('helvetica', 'normal')
      doc.setFontSize(10)
    }
    doc.text(label, pageW - M - 210, ty)
    doc.text(value, pageW - M - 10, ty, { align: 'right' })
    ty += bold ? 30 : 18
  }

  // ---- notes + terms -----------------------------------------------
  doc.setTextColor(...SLATE)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)

  if (quote.notes) {
    doc.setFont('helvetica', 'bold')
    doc.text('Notes', M, ty)
    doc.setFont('helvetica', 'normal')
    ty += 14
    const wrapped = doc.splitTextToSize(quote.notes, pageW - M * 2)
    doc.text(wrapped, M, ty)
    ty += wrapped.length * 12 + 10
  }

  if (settings.quote_terms) {
    doc.setFont('helvetica', 'bold')
    doc.text('Terms', M, ty)
    doc.setFont('helvetica', 'normal')
    ty += 14
    const wrapped = doc.splitTextToSize(settings.quote_terms, pageW - M * 2)
    doc.text(wrapped, M, ty)
  }

  // ---- footer ------------------------------------------------------
  const pageH = doc.internal.pageSize.getHeight()
  doc.setFillColor(...ORANGE)
  doc.rect(0, pageH - 4, pageW, 4, 'F')
  doc.setFontSize(8)
  doc.setTextColor(...SLATE)
  doc.text(
    `${settings.company_name} — quotation ${quote.quote_ref}`,
    pageW / 2, pageH - 16, { align: 'center' },
  )

  doc.save(`${quote.quote_ref}-${lead.company_name.replace(/[^\w-]+/g, '-')}.pdf`)
}
