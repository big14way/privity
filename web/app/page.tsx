import { Hero, Nav } from '@/components/landing/Hero';
import {
  Actions,
  Closing,
  Footer,
  Loan,
  Measured,
  Privacy,
  Proof,
  Questions,
  Roles,
  Stack,
} from '@/components/landing/Sections';

export default function Home() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <Loan />
        <Actions />
        <Privacy />
        <Measured />
        <Stack />
        <Proof />
        <Roles />
        <Questions />
        <Closing />
      </main>
      <Footer />
    </>
  );
}
