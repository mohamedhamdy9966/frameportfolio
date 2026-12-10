"use client";
import { createContext, useContext } from "react";
import { siteConfig } from "../constants/constants";

/**
 * Site-wide contact details, resolved on the server by `Layout` (live values
 * from the content API when available, static constants otherwise) and handed
 * to every client component so no two surfaces can drift apart.
 *
 * The default is the static config, so a component rendered outside the
 * provider — e.g. the 404 page — still has a valid object.
 */
const SiteConfigContext = createContext(siteConfig);

export const SiteConfigProvider = ({ value, children }) => (
  <SiteConfigContext.Provider value={value || siteConfig}>
    {children}
  </SiteConfigContext.Provider>
);

export const useSiteConfig = () => useContext(SiteConfigContext);
