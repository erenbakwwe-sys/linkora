import type { Metadata } from 'next';
import { LegalDocument, LEGAL_VERSION } from '@/components/legal/LegalDocument';

export const metadata: Metadata = { title: 'AGB für Partnerfirmen | Linkora', robots: { index: false } };

export default function AgbPage() {
  return (
    <LegalDocument
      title="Allgemeine Geschäftsbedingungen für Partnerfirmen"
      version={LEGAL_VERSION}
      intro="Diese Bedingungen regeln die Nutzung der Plattform Linkora durch Unternehmen (Partnerfirmen), die vom Plattformbetreiber eingeladen wurden, insbesondere Call-Center, die über die Plattform Leads erfassen, bearbeiten und an den Plattformbetreiber übergeben."
      sections={[
        {
          title: 'Geltungsbereich und Vertragsschluss',
          paragraphs: [
            'Die Plattform richtet sich ausschließlich an Unternehmer im Sinne von § 14 BGB. Der Vertrag kommt zustande, wenn ein vertretungsberechtigter Administrator der Partnerfirma die Einladung annimmt und diesen Bedingungen zustimmt.',
            'Abweichende Bedingungen der Partnerfirma gelten nur, wenn der Plattformbetreiber ihnen schriftlich zustimmt.',
          ],
        },
        {
          title: 'Leistungen der Plattform',
          paragraphs: [
            'Der Plattformbetreiber stellt eine Software zur Verwaltung von Leads, Projekten, Benutzern und Telefonie bereit. Die Partnerfirma erhält einen eigenen, von anderen Firmen getrennten Bereich.',
            'Leads, die die Partnerfirma erfasst, werden dem Plattformbetreiber zur Prüfung vorgelegt. Der Plattformbetreiber entscheidet über die Weitergabe an Abnehmer und legt den Status (z. B. bestätigt, verkauft, storniert) fest.',
          ],
        },
        {
          title: 'Pflichten der Partnerfirma',
          paragraphs: [
            'Die Partnerfirma darf nur Leads erfassen, für die eine wirksame Einwilligung der betroffenen Person in die Kontaktaufnahme und Weitergabe vorliegt (insbesondere nach § 7 UWG und Art. 6 DSGVO). Sie dokumentiert diese Einwilligung und weist sie auf Anfrage nach.',
            'Zugangsdaten sind geheim zu halten. Die Partnerfirma ist für alle Handlungen ihrer Benutzer verantwortlich.',
            'Unzulässige, gefälschte oder doppelt eingereichte Leads dürfen nicht übermittelt werden.',
          ],
        },
        {
          title: 'Vergütung',
          paragraphs: [
            'Die Vergütung der Partnerfirma (z. B. Provision je bestätigtem Verkauf) und etwaige Entgelte für die Nutzung der Plattform richten sich nach der gesonderten Vereinbarung bzw. der in der Plattform angezeigten Konditionen.',
            'Ein Anspruch auf Vergütung entsteht erst, wenn der Plattformbetreiber den Verkauf bestätigt hat. Stornierte oder zurückgegebene Leads werden nicht vergütet.',
          ],
        },
        {
          title: 'Datenschutz und Zugriff des Plattformbetreibers',
          paragraphs: [
            'Soweit der Plattformbetreiber personenbezogene Daten im Auftrag der Partnerfirma verarbeitet, gilt der Auftragsverarbeitungsvertrag (AVV), der Bestandteil dieser Bedingungen ist.',
            'Der Plattformbetreiber kann die Leads der Partnerfirma einsehen und bearbeiten, um sie zu prüfen und weiterzuleiten. Jeder solche Zugriff wird protokolliert und ist für die Administratoren der Partnerfirma im Zugriffsprotokoll einsehbar.',
          ],
        },
        {
          title: 'Verfügbarkeit und Haftung',
          paragraphs: [
            'Der Plattformbetreiber bemüht sich um eine hohe Verfügbarkeit, schuldet jedoch keine ununterbrochene Erreichbarkeit.',
            'Der Plattformbetreiber haftet unbeschränkt bei Vorsatz, grober Fahrlässigkeit sowie bei Verletzung von Leben, Körper oder Gesundheit. Bei leichter Fahrlässigkeit haftet er nur bei Verletzung wesentlicher Vertragspflichten und begrenzt auf den vertragstypischen, vorhersehbaren Schaden.',
          ],
        },
        {
          title: 'Laufzeit, Kündigung und Sperrung',
          paragraphs: [
            'Der Vertrag läuft auf unbestimmte Zeit und kann von beiden Seiten mit einer Frist von 30 Tagen zum Monatsende in Textform gekündigt werden. Das Recht zur außerordentlichen Kündigung bleibt unberührt.',
            'Bei schwerwiegenden Verstößen, insbesondere gegen § 3 dieser Bedingungen, kann der Plattformbetreiber den Zugang sofort sperren.',
          ],
        },
        {
          title: 'Änderungen und Schlussbestimmungen',
          paragraphs: [
            'Änderungen dieser Bedingungen werden in der Plattform angezeigt und gelten, sobald ein Administrator der Partnerfirma ihnen zugestimmt hat.',
            'Es gilt das Recht der Bundesrepublik Deutschland. Gerichtsstand ist, soweit zulässig, der Sitz des Plattformbetreibers.',
          ],
        },
      ]}
    />
  );
}
