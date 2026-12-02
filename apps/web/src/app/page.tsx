import { Schibsted_Grotesk } from 'next/font/google';
import HomePage from '@/components/home/HomePage';

const grotesk = Schibsted_Grotesk({ subsets: ['latin', 'latin-ext'], weight: ['400', '500', '600', '700'], display: 'swap' });

export default function Page() {
  return <HomePage fontClass={grotesk.className} />;
}
