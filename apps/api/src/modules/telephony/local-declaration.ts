import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';

const safe = (s: any) =>
  String(s ?? '')
    .replace(/[–—]/g, '-')
    .replace(/[„“]/g, '"')
    .replace(/[^\x20-\x7E\xA0-\xFF€]/g, '');

export interface DeclarationData {
  company: string;
  street: string;
  postalCode: string;
  city: string;
  registerNumber?: string;
  contactName?: string;
  areaCode: string;
  numbers: string[];
}

/**
 * Declaration of the local connection to an area code ("Ortsbezug") for geographic numbers: the
 * customer confirms a residence / seat / branch within the local network and signs it.
 */
export async function renderLocalDeclaration(d: DeclarationData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Erklärung zum Ortsbezug für Ortsnetzrufnummern');
  const page = doc.addPage([595.28, 841.89]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const L = 60;
  const W = 595.28 - 2 * L;
  let y = 780;
  const ink = rgb(0.1, 0.12, 0.16);
  const grey = rgb(0.42, 0.45, 0.5);

  const text = (s: string, size = 10.5, f: PDFFont = font, color = ink) => {
    page.drawText(safe(s), { x: L, y, size, font: f, color });
  };
  // simple word wrap
  const para = (s: string, size = 10.5, gap = 6) => {
    const words = safe(s).split(' ');
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(next, size) > W) {
        text(line, size);
        y -= size + 4;
        line = w;
      } else line = next;
    }
    if (line) {
      text(line, size);
      y -= size + 4;
    }
    y -= gap;
  };
  const field = (label: string, value: string) => {
    page.drawText(safe(label), { x: L, y, size: 9, font, color: grey });
    page.drawText(safe(value || ''), { x: L + 170, y, size: 10.5, font: bold, color: ink });
    page.drawLine({ start: { x: L + 168, y: y - 3 }, end: { x: L + W, y: y - 3 }, thickness: 0.5, color: rgb(0.75, 0.77, 0.8) });
    y -= 22;
  };
  const box = (label: string) => {
    page.drawRectangle({ x: L, y: y - 2, width: 9, height: 9, borderColor: ink, borderWidth: 0.8 });
    page.drawText(safe(label), { x: L + 16, y, size: 10, font, color: ink });
    y -= 17;
  };

  text('Erklärung zum Ortsbezug', 18, bold);
  y -= 20;
  text('für die Zuteilung von Ortsnetzrufnummern (Nummernplan der Bundesnetzagentur)', 10, font, grey);
  y -= 30;

  field('Firma / Name', d.company);
  field('Anschrift im Ortsnetz', d.street);
  field('PLZ / Ort', [d.postalCode, d.city].filter(Boolean).join(' '));
  field('Handelsregisternummer', d.registerNumber || '');
  field('Ortsnetz (Vorwahl)', d.areaCode ? `0${d.areaCode.replace(/^0+/, '')}` : '');
  field('Rufnummer(n)', d.numbers.join(', '));
  y -= 6;

  para(
    'Hiermit erklären wir, dass wir im Bereich des oben genannten Ortsnetzes ansässig sind und die zugeteilten Rufnummern dort nutzen. Der Ortsbezug besteht durch (bitte ankreuzen):',
  );
  box('Geschäftssitz der Firma im Ortsnetz');
  box('Niederlassung / Betriebsstätte im Ortsnetz');
  box('Wohnsitz (bei Einzelpersonen)');
  y -= 6;
  para(
    'Wir verpflichten uns, die Rufnummern nur im Rahmen der Vorgaben der Bundesnetzagentur zu nutzen, insbesondere sie nicht an Dritte ohne Ortsbezug weiterzugeben, und einen Wegfall des Ortsbezugs unverzüglich mitzuteilen. Die Angaben sind vollständig und richtig; Nachweise (z. B. Gewerbeanmeldung, Handelsregisterauszug, aktuelle Rechnung an diese Anschrift) legen wir auf Anforderung vor.',
  );
  y -= 30;

  page.drawLine({ start: { x: L, y }, end: { x: L + 200, y }, thickness: 0.6, color: ink });
  page.drawLine({ start: { x: L + 260, y }, end: { x: L + W, y }, thickness: 0.6, color: ink });
  y -= 13;
  page.drawText('Ort, Datum', { x: L, y, size: 9, font, color: grey });
  page.drawText(safe('Unterschrift der vertretungsberechtigten Person'), { x: L + 260, y, size: 9, font, color: grey });
  y -= 30;
  page.drawLine({ start: { x: L + 260, y }, end: { x: L + W, y }, thickness: 0.6, color: ink });
  y -= 13;
  page.drawText(safe(`Name in Druckbuchstaben${d.contactName ? `: ${d.contactName}` : ''}`), { x: L + 260, y, size: 9, font, color: grey });

  return doc.save();
}
