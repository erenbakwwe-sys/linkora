export type HomeLocale = 'de' | 'tr' | 'en';

export interface HomeCopy {
  nav: { how: string; sheet: string; industries: string; region: string; faq: string; login: string; cta: string; partners: string };
  hero: { title: string; lead: string; ctaPrimary: string; ctaSecondary: string; note: string; trust: string[] };
  band: { title: string; text: string; buyers: string; partners: string };
  panel: { title: string; filter: string[]; cols: string[]; status: Record<string, string>; feedback: string; feedbackText: string; caption: string };
  demo: { title: string; lead: string; points: string[] };
  map: { title: string; lead: string; products: string; states: string; none: string; button: string; credit: string };
  live: { call: string; agent: string; customer: string; sheet: string; checked: string; handover: string };
  sheet: { title: string; lead: string; rows: { label: string; text: string }[] };
  process: { title: string; lead: string; steps: { title: string; text: string }[] };
  industries: { title: string; lead: string; asked: string; request: string; items: { name: string; questions: string[] }[] };
  region: { title: string; lead: string; zoneLabel: string; plzLabel: string; plzPlaceholder: string; button: string; hint: string; selected: string };
  audience: {
    title: string;
    buyers: { title: string; text: string; cta: string };
    partners: { title: string; text: string; cta: string };
  };
  faq: { title: string; items: { q: string; a: string }[] };
  footer: { tagline: string; product: string; company: string; legal: string; imprint: string; privacy: string; login: string; contact: string };
}

const industries = {
  de: [
    { name: 'Treppenlift', questions: ['Treppenform und Etagen', 'Für wen ist der Lift', 'Pflegegrad', 'Eigentümer oder Mieter', 'Gewünschter Zeitrahmen'] },
    { name: 'Photovoltaik', questions: ['Dachform und Ausrichtung', 'Jährlicher Stromverbrauch', 'Speicher gewünscht', 'Eigentümer oder Mieter'] },
    { name: 'Wärmepumpe', questions: ['Gebäudeart und Baujahr', 'Aktuelle Heizung', 'Wohnfläche', 'Eigentümer oder Mieter'] },
    { name: 'Badsanierung', questions: ['Teil- oder Komplettsanierung', 'Barrierefreier Umbau', 'Größe des Bades', 'Gewünschter Zeitrahmen'] },
    { name: 'Hausnotruf', questions: ['Für wen ist der Notruf', 'Pflegegrad', 'Wohnsituation', 'Kostenübernahme durch die Pflegekasse'] },
    { name: 'Elektromobil', questions: ['Einsatz drinnen oder draußen', 'Benötigte Reichweite', 'Abstellplatz vorhanden', 'Pflegegrad'] },
  ],
  tr: [
    { name: 'Merdiven asansörü', questions: ['Merdiven şekli ve kat sayısı', 'Asansör kimin için', 'Bakım derecesi (Pflegegrad)', 'Ev sahibi mi kiracı mı', 'İstenen zaman'] },
    { name: 'Güneş enerjisi', questions: ['Çatı şekli ve yönü', 'Yıllık elektrik tüketimi', 'Batarya isteniyor mu', 'Ev sahibi mi kiracı mı'] },
    { name: 'Isı pompası', questions: ['Bina tipi ve yapım yılı', 'Mevcut ısıtma', 'Yaşam alanı', 'Ev sahibi mi kiracı mı'] },
    { name: 'Banyo yenileme', questions: ['Kısmi ya da komple', 'Engelsiz dönüşüm', 'Banyo büyüklüğü', 'İstenen zaman'] },
    { name: 'Acil çağrı sistemi', questions: ['Sistem kimin için', 'Bakım derecesi', 'Yaşam durumu', 'Bakım sigortası karşılıyor mu'] },
    { name: 'Elektrikli scooter', questions: ['İç mekân mı dış mekân mı', 'Gereken menzil', 'Park yeri var mı', 'Bakım derecesi'] },
  ],
  en: [
    { name: 'Stairlifts', questions: ['Staircase shape and floors', 'Who the lift is for', 'Care level (Pflegegrad)', 'Owner or tenant', 'Desired timeframe'] },
    { name: 'Solar PV', questions: ['Roof shape and orientation', 'Annual electricity use', 'Battery wanted', 'Owner or tenant'] },
    { name: 'Heat pumps', questions: ['Building type and year', 'Current heating', 'Living space', 'Owner or tenant'] },
    { name: 'Bathroom renovation', questions: ['Partial or full renovation', 'Barrier-free conversion', 'Bathroom size', 'Desired timeframe'] },
    { name: 'Home emergency call', questions: ['Who the system is for', 'Care level', 'Living situation', 'Covered by care insurance'] },
    { name: 'Mobility scooters', questions: ['Indoor or outdoor use', 'Range needed', 'Parking space available', 'Care level'] },
  ],
};

export const homeCopy: Record<HomeLocale, HomeCopy> = {
  de: {
    nav: { how: 'Ablauf', sheet: 'Leistung', industries: 'Branchen', region: 'Gebiet', faq: 'Fragen', login: 'Login', cta: 'Gebiet anfragen', partners: 'Callcenter-Partner' },
    hero: {
      title: 'Kundenanfragen, die vor der Übergabe ein Gespräch geführt haben.',
      lead: 'Linkora ruft jede Anfrage an, fragt die Angaben ab, die Ihr Vertrieb braucht, und übergibt nur Kunden mit dokumentierter Einwilligung – in Ihrer Region, für Ihr Produkt.',
      ctaPrimary: 'Gebiet anfragen',
      ctaSecondary: 'So läuft die Prüfung',
      note: 'Für Fachbetriebe aus Treppenlift, Solar, Wärmepumpe, Bad, Hausnotruf und Elektromobilität.',
      trust: ['Jeder Lead telefonisch geprüft', 'Einwilligung mit Zeitpunkt und Quelle', 'Übergabe per Schnittstelle oder Portal'],
    },
    band: {
      title: 'Leads beziehen oder Leads qualifizieren?',
      text: 'Fachbetriebe erhalten geprüfte Anfragen für ihr Gebiet. Callcenter-Partner qualifizieren im Linkora-Dialer und werden pro geprüftem Lead bezahlt.',
      buyers: 'Für Fachbetriebe',
      partners: 'Für Callcenter',
    },
    panel: {
      title: 'Lead-Pipeline',
      filter: ['Alle', 'Im Gespräch', 'Geprüft', 'Übergeben'],
      cols: ['Kunde', 'Produkt', 'PLZ', 'Status'],
      status: { call: 'Im Gespräch', qc: 'In Prüfung', ok: 'Geprüft', sent: 'Übergeben' },
      feedback: 'Rückmeldung des Fachbetriebs',
      feedbackText: 'Termin vereinbart',
      caption: 'Beispielansicht mit erfundenen Daten.',
    },
    demo: {
      title: 'Vom ersten Anruf zum geprüften Lead',
      lead: 'Die Agenten arbeiten mit dem Fragenkatalog Ihres Produkts. Jede Antwort landet direkt in der Lead-Akte – Sie sehen später genau, was gefragt und was geantwortet wurde.',
      points: ['Fragenkatalog je Produkt', 'Einwilligung wird im Gespräch bestätigt', 'Unklare Fälle gehen zurück ins Gespräch'],
    },
    map: {
      title: 'Qualifizierte Anfragen dort, wo Sie arbeiten',
      lead: 'Wählen Sie Bundesländer und Produkt. Wir prüfen, welche Mengen in Ihrem Gebiet möglich sind.',
      products: 'Produkt',
      states: 'Ausgewählte Bundesländer',
      none: 'Noch keine Auswahl – klicken Sie auf die Karte.',
      button: 'Gebiet anfragen',
      credit: 'Karte: MapSVG, CC BY 4.0',
    },
    live: { call: 'Qualifizierungsgespräch', agent: 'Agentin', customer: 'Kundin', sheet: 'Lead-Akte', checked: 'Geprüft', handover: 'An Fachbetrieb übergeben' },
    sheet: {
      title: 'Was in jedem Lead steht',
      lead: 'Kein Formular-Rohdatensatz, sondern das Ergebnis eines Gesprächs. Sie sehen, was gefragt wurde und was der Kunde geantwortet hat.',
      rows: [
        { label: 'Kontakt', text: 'Name, Adresse und eine im Gespräch erreichte Telefonnummer.' },
        { label: 'Bedarf', text: 'Die produktspezifischen Angaben – vom Pflegegrad bis zur Dachausrichtung.' },
        { label: 'Entscheidung', text: 'Eigentümer oder Mieter und der gewünschte Zeitrahmen.' },
        { label: 'Einwilligung', text: 'Zeitpunkt, Quelle und Wortlaut der Einwilligung zur Kontaktaufnahme.' },
        { label: 'Erreichbarkeit', text: 'Wann der Kunde am besten zu erreichen ist.' },
      ],
    },
    process: {
      title: 'Vom Eingang bis zur Übergabe',
      lead: 'Jede Anfrage durchläuft dieselben vier Schritte. Was eine Prüfung nicht besteht, erreicht Sie nicht.',
      steps: [
        { title: 'Anfrage geht ein', text: 'Aus Formularen, Partner-Schnittstellen oder eigenen Kampagnen. Die Telefonnummer wird sofort geprüft und vereinheitlicht.' },
        { title: 'Wir rufen an', text: 'Deutschsprachige Agenten klären den Bedarf mit dem Fragenkatalog Ihres Produkts und bestätigen den Kontaktwunsch.' },
        { title: 'Qualitätskontrolle', text: 'Einwilligung, Sperrliste und Angaben werden geprüft. Unklare Fälle gehen zurück ins Gespräch statt zu Ihnen.' },
        { title: 'Übergabe und Rückmeldung', text: 'Per Schnittstelle oder Portal. Ihr Status – angenommen, Termin, Abschluss, Reklamation – fließt zurück in die Lead-Akte.' },
      ],
    },
    industries: {
      title: 'Branchen und was wir im Gespräch klären',
      lead: 'Für jedes Produkt gibt es einen eigenen Fragenkatalog. Sie bekommen die Antworten, nicht nur einen Namen.',
      asked: 'Im Gespräch geklärt',
      request: 'Leads anfragen',
      items: industries.de,
    },
    region: {
      title: 'Ist Ihr Gebiet frei?',
      lead: 'Wählen Sie die Postleitzonen, in denen Sie Kunden betreuen, oder geben Sie Ihre PLZ ein. Wir melden uns mit der Verfügbarkeit für Ihr Produkt.',
      zoneLabel: 'Postleitzonen',
      plzLabel: 'Ihre Postleitzahl',
      plzPlaceholder: 'z. B. 50667',
      button: 'Verfügbarkeit anfragen',
      hint: 'Die Anfrage ist unverbindlich.',
      selected: 'ausgewählt',
    },
    audience: {
      title: 'Zwei Seiten derselben Plattform',
      buyers: { title: 'Für Fachbetriebe', text: 'Sie legen Produkt, Gebiet und Menge fest und erhalten geprüfte Anfragen per Schnittstelle oder Portal. Reklamationen laufen über die Lead-Akte.', cta: 'Gebiet anfragen' },
      partners: { title: 'Für Callcenter-Partner', text: 'Ihre Agenten arbeiten im Linkora-Dialer mit Fragenkatalogen, Wiedervorlagen und Qualitätskontrolle. Abgerechnet wird pro geprüftem Lead.', cta: 'Partner werden' },
    },
    faq: {
      title: 'Häufige Fragen',
      items: [
        { q: 'Woher kommen die Anfragen?', a: 'Aus Online-Formularen, Partner-Schnittstellen und eigenen Kampagnen. Jede Anfrage enthält einen Einwilligungsnachweis mit Zeitpunkt und Quelle.' },
        { q: 'Wird jede Anfrage angerufen?', a: 'Ja. Ein Lead wird erst übergeben, wenn ein Gespräch stattgefunden hat und der Kunde den Kontakt durch einen Fachbetrieb bestätigt.' },
        { q: 'Bekommen andere Betriebe denselben Lead?', a: 'Das legen wir mit Ihnen fest. Exklusive Leads gehen nur an einen Betrieb in einem Gebiet.' },
        { q: 'Was passiert, wenn ein Lead nicht stimmt?', a: 'Sie melden die Reklamation mit Grund über das Portal oder die Schnittstelle. Wir prüfen sie anhand der Lead-Akte.' },
        { q: 'Wie werden Leads übergeben?', a: 'Per REST-Schnittstelle in Ihr CRM oder über das Linkora-Portal. Statusmeldungen können automatisch zurückgemeldet werden.' },
      ],
    },
    footer: { tagline: 'Telefonisch geprüfte Kundenanfragen für Fachbetriebe.', product: 'Plattform', company: 'Unternehmen', legal: 'Rechtliches', imprint: 'Impressum', privacy: 'Datenschutz', login: 'Login', contact: 'Kontakt' },
  },
  tr: {
    nav: { how: 'Süreç', sheet: 'Hizmet', industries: 'Sektörler', region: 'Bölge', faq: 'Sorular', login: 'Giriş', cta: 'Bölge sorgula', partners: 'Çağrı merkezi ortakları' },
    hero: {
      title: 'Teslimden önce telefonla görüşülmüş müşteri talepleri.',
      lead: 'Linkora her talebi arar, satış ekibinizin ihtiyaç duyduğu bilgileri sorar ve yalnızca belgelenmiş onayı olan müşterileri teslim eder – bölgenizde, ürününüz için.',
      ctaPrimary: 'Bölge sorgula',
      ctaSecondary: 'Kontrol nasıl işliyor',
      note: 'Merdiven asansörü, güneş enerjisi, ısı pompası, banyo, acil çağrı ve elektrikli mobilite firmaları için.',
      trust: ['Her lead telefonla kontrol edilir', 'Onay zamanı ve kaynağıyla', 'Arayüz veya portal ile teslim'],
    },
    band: {
      title: 'Lead almak mı, lead doğrulamak mı?',
      text: 'Firmalar bölgeleri için kontrol edilmiş talepler alır. Çağrı merkezi ortakları Linkora dialer’ında doğrulama yapar ve kontrol edilmiş lead başına ödeme alır.',
      buyers: 'Firmalar için',
      partners: 'Çağrı merkezleri için',
    },
    panel: {
      title: 'Lead hattı',
      filter: ['Tümü', 'Görüşmede', 'Kontrol edildi', 'Teslim edildi'],
      cols: ['Müşteri', 'Ürün', 'Posta kodu', 'Durum'],
      status: { call: 'Görüşmede', qc: 'Kontrolde', ok: 'Kontrol edildi', sent: 'Teslim edildi' },
      feedback: 'Firmadan geri bildirim',
      feedbackText: 'Randevu alındı',
      caption: 'Uydurma verilerle örnek görünüm.',
    },
    demo: {
      title: 'İlk aramadan kontrol edilmiş lead’e',
      lead: 'Temsilciler ürününüzün soru listesiyle çalışır. Her cevap doğrudan lead dosyasına yazılır – neyin sorulup ne cevaplandığını sonradan tam olarak görürsünüz.',
      points: ['Ürüne özel soru listesi', 'Onay görüşmede doğrulanır', 'Belirsiz durumlar yeniden görüşmeye gider'],
    },
    map: {
      title: 'Çalıştığınız yerde doğrulanmış talepler',
      lead: 'Eyaletleri ve ürünü seçin. Bölgenizde hangi miktarların mümkün olduğunu kontrol ederiz.',
      products: 'Ürün',
      states: 'Seçili eyaletler',
      none: 'Henüz seçim yok – haritaya tıklayın.',
      button: 'Bölge sorgula',
      credit: 'Harita: MapSVG, CC BY 4.0',
    },
    live: { call: 'Doğrulama görüşmesi', agent: 'Temsilci', customer: 'Müşteri', sheet: 'Lead dosyası', checked: 'Kontrol edildi', handover: 'Firmaya teslim edildi' },
    sheet: {
      title: 'Her lead’de neler var',
      lead: 'Ham form verisi değil, bir görüşmenin sonucu. Neyin sorulduğunu ve müşterinin ne cevap verdiğini görürsünüz.',
      rows: [
        { label: 'İletişim', text: 'Ad, adres ve görüşmede ulaşılan telefon numarası.' },
        { label: 'İhtiyaç', text: 'Ürüne özel bilgiler – bakım derecesinden çatı yönüne kadar.' },
        { label: 'Karar', text: 'Ev sahibi mi kiracı mı ve istenen zaman.' },
        { label: 'Onay', text: 'İletişim onayının zamanı, kaynağı ve metni.' },
        { label: 'Ulaşılabilirlik', text: 'Müşteriye en iyi ne zaman ulaşılır.' },
      ],
    },
    process: {
      title: 'Talepten teslime',
      lead: 'Her talep aynı dört adımdan geçer. Kontrolü geçemeyen size ulaşmaz.',
      steps: [
        { title: 'Talep gelir', text: 'Formlardan, ortak arayüzlerinden veya kampanyalardan. Telefon numarası hemen kontrol edilir ve standart hale getirilir.' },
        { title: 'Arıyoruz', text: 'Almanca konuşan temsilciler ürününüzün soru listesiyle ihtiyacı netleştirir ve iletişim isteğini doğrular.' },
        { title: 'Kalite kontrol', text: 'Onay, engelli listesi ve bilgiler kontrol edilir. Belirsiz durumlar size değil, yeniden görüşmeye gider.' },
        { title: 'Teslim ve geri bildirim', text: 'Arayüz veya portal üzerinden. Durumunuz – kabul, randevu, satış, itiraz – lead dosyasına geri yazılır.' },
      ],
    },
    industries: {
      title: 'Sektörler ve görüşmede netleştirdiklerimiz',
      lead: 'Her ürün için ayrı bir soru listesi var. Sadece bir isim değil, cevapları alırsınız.',
      asked: 'Görüşmede netleşir',
      request: 'Lead talep et',
      items: industries.tr,
    },
    region: {
      title: 'Bölgeniz müsait mi?',
      lead: 'Müşterilerinize hizmet verdiğiniz posta bölgelerini seçin veya posta kodunuzu girin. Ürününüz için müsaitlik bilgisiyle dönüş yaparız.',
      zoneLabel: 'Posta bölgeleri',
      plzLabel: 'Posta kodunuz',
      plzPlaceholder: 'örn. 50667',
      button: 'Müsaitlik sor',
      hint: 'Talep bağlayıcı değildir.',
      selected: 'seçili',
    },
    audience: {
      title: 'Aynı platformun iki tarafı',
      buyers: { title: 'Firmalar için', text: 'Ürün, bölge ve miktarı siz belirlersiniz; kontrol edilmiş talepleri arayüz veya portal üzerinden alırsınız. İtirazlar lead dosyası üzerinden yürür.', cta: 'Bölge sorgula' },
      partners: { title: 'Çağrı merkezi ortakları için', text: 'Temsilcileriniz Linkora dialer’ında soru listeleri, geri aramalar ve kalite kontrolle çalışır. Ödeme, kontrol edilmiş lead başına yapılır.', cta: 'Ortak ol' },
    },
    faq: {
      title: 'Sık sorulan sorular',
      items: [
        { q: 'Talepler nereden geliyor?', a: 'Online formlardan, ortak arayüzlerinden ve kendi kampanyalarımızdan. Her talep zaman ve kaynak içeren bir onay kaydı taşır.' },
        { q: 'Her talep aranıyor mu?', a: 'Evet. Bir lead, ancak görüşme yapıldıktan ve müşteri bir firma tarafından aranmayı onayladıktan sonra teslim edilir.' },
        { q: 'Aynı lead başka firmalara da gidiyor mu?', a: 'Bunu sizinle birlikte belirleriz. Özel (exklusiv) lead’ler bir bölgede yalnızca bir firmaya gider.' },
        { q: 'Bir lead doğru değilse ne olur?', a: 'İtirazı sebebiyle birlikte portal veya arayüz üzerinden bildirirsiniz. Lead dosyasına göre inceleriz.' },
        { q: 'Lead’ler nasıl teslim ediliyor?', a: 'REST arayüzüyle CRM’inize veya Linkora portalı üzerinden. Durum bildirimleri otomatik geri gönderilebilir.' },
      ],
    },
    footer: { tagline: 'Firmalar için telefonla doğrulanmış müşteri talepleri.', product: 'Platform', company: 'Şirket', legal: 'Yasal', imprint: 'Künye', privacy: 'Gizlilik', login: 'Giriş', contact: 'İletişim' },
  },
  en: {
    nav: { how: 'Process', sheet: 'What you get', industries: 'Industries', region: 'Region', faq: 'FAQ', login: 'Log in', cta: 'Check your region', partners: 'Call center partners' },
    hero: {
      title: 'Customer enquiries that have had a phone call before they reach you.',
      lead: 'Linkora calls every enquiry, asks the questions your sales team needs answered and only hands over customers with documented consent – in your region, for your product.',
      ctaPrimary: 'Check your region',
      ctaSecondary: 'How we check leads',
      note: 'For installers of stairlifts, solar, heat pumps, bathrooms, emergency call systems and mobility scooters in Germany.',
      trust: ['Every lead checked by phone', 'Consent with time and source', 'Delivered via API or portal'],
    },
    band: {
      title: 'Buying leads or qualifying them?',
      text: 'Installers receive checked enquiries for their region. Call center partners qualify in the Linkora dialer and are paid per checked lead.',
      buyers: 'For installers',
      partners: 'For call centers',
    },
    panel: {
      title: 'Lead pipeline',
      filter: ['All', 'On a call', 'Checked', 'Handed over'],
      cols: ['Customer', 'Product', 'Postcode', 'Status'],
      status: { call: 'On a call', qc: 'In review', ok: 'Checked', sent: 'Handed over' },
      feedback: 'Feedback from the installer',
      feedbackText: 'Appointment booked',
      caption: 'Example view with made-up data.',
    },
    demo: {
      title: 'From the first call to a checked lead',
      lead: 'Agents work with your product’s question set. Every answer goes straight into the lead file – later you see exactly what was asked and answered.',
      points: ['Question set per product', 'Consent confirmed on the call', 'Unclear cases go back to the phone'],
    },
    map: {
      title: 'Qualified enquiries where you work',
      lead: 'Choose federal states and a product. We check which volumes are possible in your region.',
      products: 'Product',
      states: 'Selected states',
      none: 'Nothing selected yet – click the map.',
      button: 'Check your region',
      credit: 'Map: MapSVG, CC BY 4.0',
    },
    live: { call: 'Qualification call', agent: 'Agent', customer: 'Customer', sheet: 'Lead file', checked: 'Checked', handover: 'Handed over to installer' },
    sheet: {
      title: 'What every lead contains',
      lead: 'Not a raw form submission but the outcome of a conversation. You see what was asked and what the customer answered.',
      rows: [
        { label: 'Contact', text: 'Name, address and a phone number we reached during the call.' },
        { label: 'Need', text: 'Product-specific details – from care level to roof orientation.' },
        { label: 'Decision', text: 'Owner or tenant, and the desired timeframe.' },
        { label: 'Consent', text: 'Time, source and wording of the consent to be contacted.' },
        { label: 'Reachability', text: 'When the customer is best reached.' },
      ],
    },
    process: {
      title: 'From enquiry to handover',
      lead: 'Every enquiry goes through the same four steps. Anything that fails a check does not reach you.',
      steps: [
        { title: 'Enquiry arrives', text: 'From forms, partner interfaces or our own campaigns. The phone number is checked and normalised straight away.' },
        { title: 'We call', text: 'German-speaking agents clarify the need with your product’s question set and confirm the customer wants to be contacted.' },
        { title: 'Quality control', text: 'Consent, do-not-call list and answers are checked. Unclear cases go back to the phone, not to you.' },
        { title: 'Handover and feedback', text: 'Via API or portal. Your status – accepted, appointment, sale, complaint – flows back into the lead file.' },
      ],
    },
    industries: {
      title: 'Industries and what we clarify on the call',
      lead: 'Every product has its own question set. You get the answers, not just a name.',
      asked: 'Clarified on the call',
      request: 'Request leads',
      items: industries.en,
    },
    region: {
      title: 'Is your region available?',
      lead: 'Select the postcode zones you serve or enter your postcode. We get back to you with availability for your product.',
      zoneLabel: 'Postcode zones',
      plzLabel: 'Your postcode',
      plzPlaceholder: 'e.g. 50667',
      button: 'Ask about availability',
      hint: 'The request is non-binding.',
      selected: 'selected',
    },
    audience: {
      title: 'Two sides of one platform',
      buyers: { title: 'For installers', text: 'You set product, region and volume and receive checked enquiries via API or portal. Complaints are handled through the lead file.', cta: 'Check your region' },
      partners: { title: 'For call center partners', text: 'Your agents work in the Linkora dialer with question sets, call-backs and quality control. You are paid per checked lead.', cta: 'Become a partner' },
    },
    faq: {
      title: 'Frequently asked questions',
      items: [
        { q: 'Where do the enquiries come from?', a: 'From online forms, partner interfaces and our own campaigns. Every enquiry carries a consent record with time and source.' },
        { q: 'Is every enquiry called?', a: 'Yes. A lead is only handed over after a conversation in which the customer confirms they want to be contacted by an installer.' },
        { q: 'Do other companies get the same lead?', a: 'We agree that with you. Exclusive leads go to one company per region only.' },
        { q: 'What if a lead is wrong?', a: 'You file a complaint with a reason via the portal or API. We review it against the lead file.' },
        { q: 'How are leads delivered?', a: 'Via REST API into your CRM or through the Linkora portal. Status updates can be reported back automatically.' },
      ],
    },
    footer: { tagline: 'Phone-checked customer enquiries for installers.', product: 'Platform', company: 'Company', legal: 'Legal', imprint: 'Imprint', privacy: 'Privacy', login: 'Log in', contact: 'Contact' },
  },
};

/** German postcode zones (Leitzonen) with the larger cities in each – used for the region picker. */
export const plzZones: { zone: string; cities: string }[] = [
  { zone: '0', cities: 'Dresden, Leipzig, Chemnitz' },
  { zone: '1', cities: 'Berlin, Potsdam, Rostock' },
  { zone: '2', cities: 'Hamburg, Bremen, Kiel' },
  { zone: '3', cities: 'Hannover, Kassel, Magdeburg' },
  { zone: '4', cities: 'Düsseldorf, Dortmund, Essen' },
  { zone: '5', cities: 'Köln, Bonn, Aachen' },
  { zone: '6', cities: 'Frankfurt, Mainz, Saarbrücken' },
  { zone: '7', cities: 'Stuttgart, Karlsruhe, Freiburg' },
  { zone: '8', cities: 'München, Augsburg, Ulm' },
  { zone: '9', cities: 'Nürnberg, Würzburg, Regensburg' },
];
