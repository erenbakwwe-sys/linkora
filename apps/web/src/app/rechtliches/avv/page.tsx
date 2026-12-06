import type { Metadata } from 'next';
import { LegalDocument, LEGAL_VERSION } from '@/components/legal/LegalDocument';

export const metadata: Metadata = { title: 'Auftragsverarbeitungsvertrag (AVV) | Linkora', robots: { index: false } };

export default function AvvPage() {
  return (
    <LegalDocument
      title="Vertrag über die Auftragsverarbeitung (Art. 28 DSGVO)"
      version={LEGAL_VERSION}
      intro="Zwischen der Partnerfirma (Verantwortlicher, im Folgenden „Auftraggeber“) und dem Plattformbetreiber (Auftragsverarbeiter, im Folgenden „Auftragnehmer“). Dieser Vertrag konkretisiert die datenschutzrechtlichen Pflichten bei der Nutzung der Plattform."
      sections={[
        {
          title: 'Gegenstand, Dauer, Art und Zweck',
          paragraphs: [
            'Der Auftragnehmer betreibt die Plattform, speichert die vom Auftraggeber erfassten Daten und verarbeitet sie, um Leads zu verwalten, zu prüfen und – soweit vereinbart – an Abnehmer weiterzuleiten. Die Dauer entspricht der Laufzeit des Hauptvertrags (AGB).',
          ],
        },
        {
          title: 'Art der Daten und Kreis der Betroffenen',
          paragraphs: [
            'Betroffene: Interessenten und Kunden des Auftraggebers (Leads), Benutzer des Auftraggebers.',
            'Daten: Namen, Anschriften, Telefonnummern, E-Mail-Adressen, Angaben zum Interesse (z. B. Produkt, Objekt), Gesprächsnotizen, Einwilligungsnachweise, Gesprächsaufzeichnungen soweit aktiviert, Benutzer- und Protokolldaten.',
          ],
        },
        {
          title: 'Weisungen',
          paragraphs: [
            'Der Auftragnehmer verarbeitet die Daten nur auf dokumentierte Weisung des Auftraggebers. Als Weisung gilt auch die Nutzung der Plattformfunktionen und die vereinbarte Prüfung und Weiterleitung der Leads. Hält der Auftragnehmer eine Weisung für rechtswidrig, informiert er den Auftraggeber unverzüglich.',
          ],
        },
        {
          title: 'Vertraulichkeit und Zugriffsprotokoll',
          paragraphs: [
            'Der Auftragnehmer setzt nur Personen ein, die zur Vertraulichkeit verpflichtet sind.',
            'Zugriffe des Auftragnehmers auf Leads des Auftraggebers (Ansehen, Export, Statusänderung, Weiterleitung) werden mit Person und Zeitpunkt protokolliert. Der Auftraggeber kann das Protokoll in der Plattform jederzeit einsehen.',
          ],
        },
        {
          title: 'Technische und organisatorische Maßnahmen',
          paragraphs: [
            'Verschlüsselte Übertragung (TLS); strikte Trennung der Daten der Firmen auf Datenbankebene; verschlüsselte Speicherung von Zugangsschlüsseln der Integrationen; rollenbasierte Berechtigungen; Zwei-Faktor-Anmeldung für die Plattformverwaltung; Protokollierung sicherheitsrelevanter Vorgänge; Hosting in Rechenzentren in der EU bzw. bei Anbietern mit geeigneten Garantien.',
            'Der Auftragnehmer darf die Maßnahmen an den Stand der Technik anpassen, sofern das Schutzniveau nicht unterschritten wird.',
          ],
        },
        {
          title: 'Unterauftragsverarbeiter',
          paragraphs: [
            'Der Auftraggeber stimmt dem Einsatz von Unterauftragsverarbeitern für Hosting, Datenbank und Telefonie zu. Eine aktuelle Liste stellt der Auftragnehmer auf Anfrage zur Verfügung und informiert über beabsichtigte Änderungen; der Auftraggeber kann aus wichtigem Grund widersprechen.',
            'Die Weitergabe von Leads an Abnehmer erfolgt nur im Rahmen der Einwilligung der betroffenen Personen und der Vereinbarung mit dem Auftraggeber.',
          ],
        },
        {
          title: 'Rechte der Betroffenen und Unterstützung',
          paragraphs: [
            'Der Auftragnehmer unterstützt den Auftraggeber bei der Beantwortung von Anfragen betroffener Personen (Auskunft, Berichtigung, Löschung, Widerspruch) sowie bei Datenschutz-Folgenabschätzungen und Meldungen nach Art. 33, 34 DSGVO.',
          ],
        },
        {
          title: 'Meldung von Verletzungen',
          paragraphs: [
            'Der Auftragnehmer meldet dem Auftraggeber Verletzungen des Schutzes personenbezogener Daten unverzüglich, möglichst innerhalb von 24 Stunden nach Bekanntwerden.',
          ],
        },
        {
          title: 'Kontrollrechte',
          paragraphs: [
            'Der Auftraggeber kann sich nach rechtzeitiger Ankündigung von der Einhaltung dieses Vertrags überzeugen. Der Auftragnehmer stellt die erforderlichen Informationen zur Verfügung.',
          ],
        },
        {
          title: 'Löschung und Rückgabe',
          paragraphs: [
            'Nach Vertragsende gibt der Auftragnehmer die Daten auf Wunsch als Export heraus und löscht sie anschließend, soweit keine gesetzlichen Aufbewahrungspflichten bestehen.',
          ],
        },
      ]}
    />
  );
}
