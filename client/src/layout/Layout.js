"use client";
import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { usePathname } from "next/navigation";
import Footer from "../components/Footer/Footer";
import Header from "../components/Header/Header";
import ScrollTools from "../components/ScrollTools/ScrollTools";
import { SiteConfigProvider } from "../lib/site-context";
import { Container } from "./LayoutStyles";

const pageVariants = {
  initial: { opacity: 0, y: 16 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] },
  },
  exit: { opacity: 0, y: -12, transition: { duration: 0.3, ease: "easeIn" } },
};

/**
 * `site` is resolved on the server (see app/page.js) from the content API,
 * falling back to the static constants. It is shared with every client
 * component through context so contact details live in exactly one place.
 */
export const Layout = ({ children, site }) => {
  const pathname = usePathname();

  return (
    <SiteConfigProvider value={site}>
      <Container>
        <ScrollTools />
        <Header />
        {/* First tabbable element — keyboard users skip the long header nav. */}
        <a href="#main-content" className="skip-link">
          Skip to content
        </a>
        <AnimatePresence mode="wait">
          <motion.main
            id="main-content"
            key={pathname}
            variants={pageVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            {children}
          </motion.main>
        </AnimatePresence>
        <Footer />
      </Container>
    </SiteConfigProvider>
  );
};
