/** Texts for the regulator's requirements – our own wording, in the user's language. */
export type Kind = 'contact' | 'proof_of_address' | 'identity' | 'local_form' | 'local_address' | 'company_number' | 'other';
type L = 'de' | 'tr' | 'en';

export const REQ_TEXT: Record<Kind, Record<L, { title: string; help: string; example?: string }>> = {
  contact: {
    de: { title: 'Kontaktdaten', help: 'Ansprechpartner (Vor- und Nachname), Firmenname und eine Telefonnummer, unter der Sie erreichbar sind.' },
    tr: { title: 'İletişim bilgileri', help: 'Yetkili kişi (ad soyad), firma adı ve size ulaşılabilecek bir telefon numarası.' },
    en: { title: 'Contact details', help: 'Contact person (first and last name), company name and a phone number where you can be reached.' },
  },
  proof_of_address: {
    de: {
      title: 'Adressnachweis (nicht älter als 3 Monate)',
      help: 'Ein Dokument, das Ihren Firmennamen und die Anschrift im Ortsnetz zeigt.',
      example: 'Kontoauszug, Rechnung (Strom, Telefon, Internet), Schreiben vom Finanzamt oder einer Behörde. Miet- und Pachtverträge werden nicht akzeptiert.',
    },
    tr: {
      title: 'Adres belgesi (son 3 ay içinde)',
      help: 'Firma adınızı ve bölgedeki adresinizi gösteren bir belge.',
      example: 'Banka ekstresi, fatura (elektrik, telefon, internet), vergi dairesi veya resmi kurum yazısı. Kira sözleşmesi kabul edilmez.',
    },
    en: {
      title: 'Proof of address (not older than 3 months)',
      help: 'A document showing your company name and the address within the local area.',
      example: 'Bank statement, utility bill (power, phone, internet), letter from the tax office or an authority. Lease agreements are not accepted.',
    },
  },
  identity: {
    de: {
      title: 'Handelsregisterauszug bzw. Gewerbeanmeldung',
      help: 'Für Firmen: Handelsregisterauszug oder Gewerbeanmeldung mit Firmenname, Registernummer und Anschrift. Für Einzelpersonen: Personalausweis oder Reisepass (gültig, gut lesbar).',
    },
    tr: {
      title: 'Ticaret sicil kaydı / işletme ruhsatı',
      help: 'Firmalar için: firma adı, sicil numarası ve adresin göründüğü Handelsregisterauszug veya Gewerbeanmeldung. Şahıslar için: geçerli kimlik veya pasaport (okunaklı).',
    },
    en: {
      title: 'Commercial register extract or trade registration',
      help: 'For companies: commercial register extract or trade registration showing company name, registration number and address. For individuals: valid ID card or passport (legible).',
    },
  },
  local_form: {
    de: {
      title: 'Erklärung zum Ortsbezug (unterschrieben)',
      help: 'Die Bundesnetzagentur verlangt eine Bestätigung, dass Sie im Ortsnetz der Vorwahl ansässig sind. Vorlage herunterladen, prüfen, unterschreiben und hier hochladen.',
    },
    tr: {
      title: 'Bölgeye bağlılık beyanı (imzalı)',
      help: 'Bundesnetzagentur, alan kodunun bölgesinde bulunduğunuzu gösteren bir beyan istiyor. Şablonu indirin, kontrol edip imzalayın ve buraya yükleyin.',
    },
    en: {
      title: 'Declaration of local presence (signed)',
      help: 'The German regulator requires a confirmation that you are based within the area of the dialling code. Download the template, check, sign and upload it here.',
    },
  },
  local_address: {
    de: { title: 'Anschrift im Ortsnetz', help: 'Ihre Geschäftsanschrift innerhalb des Ortsnetzes der gewählten Vorwahl (Straße und Hausnummer).' },
    tr: { title: 'Bölgedeki adres', help: 'Seçilen alan kodunun bölgesindeki iş adresiniz (sokak ve bina numarası).' },
    en: { title: 'Address within the local area', help: 'Your business address within the area of the chosen dialling code (street and house number).' },
  },
  company_number: {
    de: { title: 'Handelsregisternummer', help: 'Für Firmen, z. B. HRB 12345 (Amtsgericht Hamburg). Einzelunternehmen ohne Eintrag: „N/A“.', example: 'HRB 12345 (Amtsgericht Hamburg)' },
    tr: { title: 'Ticaret sicil numarası', help: 'Firmalar için, ör. HRB 12345 (Amtsgericht Hamburg). Sicil kaydı olmayan şahıs işletmeleri: "N/A".', example: 'HRB 12345 (Amtsgericht Hamburg)' },
    en: { title: 'Commercial register number', help: 'For companies, e.g. HRB 12345 (Amtsgericht Hamburg). Sole traders without an entry: "N/A".', example: 'HRB 12345 (Amtsgericht Hamburg)' },
  },
  other: {
    de: { title: 'Weitere Angabe', help: 'Zusätzliche Angabe für die Rufnummernzuteilung.' },
    tr: { title: 'Ek bilgi', help: 'Numara tahsisi için ek bilgi.' },
    en: { title: 'Further information', help: 'Additional information for the number allocation.' },
  },
};

export const UI: Record<L, Record<string, string>> = {
  de: {
    intro: 'Die Bundesnetzagentur verlangt für deutsche Rufnummern Angaben zum Inhaber. Wir prüfen sie und beantragen die Nummer für Sie.',
    monthly: 'Monatlich', setup: 'Einrichtung (einmalig)', now: 'Jetzt vom Guthaben',
    name: 'Ansprechpartner (Vor- und Nachname)', business: 'Firmenname', phone: 'Telefon',
    company: 'Firmenname', first: 'Vorname (Inhaber/GF)', last: 'Nachname', street: 'Straße und Hausnummer', zip: 'PLZ', city: 'Ort',
    localHint: 'Die Anschrift muss im Ortsnetz der Vorwahl liegen.', template: 'Vorlage herunterladen (PDF)', example: 'z. B.',
    cancel: 'Abbrechen', order: 'Kostenpflichtig bestellen', ordering: 'Wird bestellt…', loading: 'Angaben werden geladen…', tooBig: 'Dokument zu groß (max. 5 MB).',
  },
  tr: {
    intro: 'Bundesnetzagentur, Alman numaraları için numara sahibi bilgisi istiyor. Bilgileri kontrol edip numarayı sizin için başvuruyoruz.',
    monthly: 'Aylık', setup: 'Kurulum (tek sefer)', now: 'Şimdi bakiyeden',
    name: 'Yetkili kişi (ad soyad)', business: 'Firma adı', phone: 'Telefon',
    company: 'Firma adı', first: 'Ad (sahip/müdür)', last: 'Soyad', street: 'Sokak ve bina no', zip: 'Posta kodu', city: 'Şehir',
    localHint: 'Adres, alan kodunun bölgesinde olmalı.', template: 'Şablonu indir (PDF)', example: 'ör.',
    cancel: 'Vazgeç', order: 'Ücretli sipariş ver', ordering: 'Sipariş veriliyor…', loading: 'Bilgiler yükleniyor…', tooBig: 'Belge çok büyük (en fazla 5 MB).',
  },
  en: {
    intro: 'The German regulator requires details about the holder of German numbers. We check them and apply for the number for you.',
    monthly: 'Monthly', setup: 'Setup (one-off)', now: 'Charged now',
    name: 'Contact person (first and last name)', business: 'Company name', phone: 'Phone',
    company: 'Company name', first: 'First name (owner/MD)', last: 'Last name', street: 'Street and number', zip: 'Postcode', city: 'City',
    localHint: 'The address must be within the area of the dialling code.', template: 'Download template (PDF)', example: 'e.g.',
    cancel: 'Cancel', order: 'Order with costs', ordering: 'Ordering…', loading: 'Loading…', tooBig: 'Document too large (max. 5 MB).',
  },
};
