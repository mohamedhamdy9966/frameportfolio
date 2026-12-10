import Acomplishments from "../components/Acomplishments/Acomplishments";
import Approach from "../components/Approach/Approach";
import Contact from "../components/Contact/Contact";
import Faq from "../components/Faq/Faq";
import Hero from "../components/Hero/Hero";
import Projects from "../components/Projects/Projects";
import Software from "../components/Software/Software";
import Technologies from "../components/Technologies/Technologies";
import Testimonials from "../components/Testimonials/Testimonials";
import Timeline from "../components/TimeLine/TimeLine";
import { Layout } from "../layout/Layout";
import { getSiteConfig } from "../lib/site";

/* Resolved at build/revalidation time: live contact details from the content
   API when it is reachable, otherwise the static constants. Either way the
   page ships complete — the API is never required for the site to render. */
export const revalidate = 300;

export default async function Home() {
  const site = await getSiteConfig();

  return (
    <Layout site={site}>
      {/* Hero */}
      <Hero />

      {/* Main focus: Software Development */}
      <Software />

      {/* Other sections */}
      <Projects />
      <Technologies />
      <Testimonials />
      <Acomplishments />
      <Timeline />
      <Approach />
      <Faq />
      <Contact />
    </Layout>
  );
}
