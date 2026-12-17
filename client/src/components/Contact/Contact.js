"use client";
import { motion, useInView } from "framer-motion";
import React, { useEffect, useMemo, useState } from "react";
import {
  MdOutlineMailOutline,
  MdOutlinePhone,
  MdOutlinePlace,
  MdOutlineWhatsapp,
} from "react-icons/md";
import {
  budgetRanges as staticBudgetRanges,
  projectTypes as staticProjectTypes,
  timelineOptions as staticTimelineOptions,
} from "../../constants/constants";
import { getFormOptions } from "../../lib/site";
import { useSiteConfig } from "../../lib/site-context";
import {
  Section,
  SectionDivider,
  SectionText,
  SectionTitle,
} from "../../styles/GlobalComponents";
import {
  Chip,
  ChipGroup,
  ContactGrid,
  ContactRail,
  ErrorText,
  Field,
  FieldRow,
  FieldSlot,
  FormCard,
  FormNote,
  Input,
  Label,
  RailCard,
  RailFact,
  RailRow,
  RailTitle,
  Select,
  Spinner,
  StatusBox,
  SubmitButton,
  SubmitRow,
  TextArea,
  WhatsappButton,
} from "./ContactStyles";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** "Under 24 hours" → "within under 24 hours" reads wrong; this keeps it
 *  grammatical for any phrasing the API returns. */
const formatResponseTime = (value) =>
  /^under\b/i.test(String(value))
    ? `in ${value.toLowerCase()}`
    : `within ${String(value).toLowerCase()}`;

/* Client-side limits. They mirror the route handler and the API DTO so the
   visitor is stopped before sending a payload the server would reject. */
const MAX_LENGTHS = {
  name: 120,
  email: 160,
  company: 120,
  phone: 40,
  projectType: 80,
  timeline: 80,
  budget: 80,
  message: 4000,
};

/** Hard stop for the submit round trip so the button can never spin
 *  forever on a hung endpoint. Matches ENQUIRY_TIMEOUT_MS upstream plus
 *  headroom for the route's own validation and forwarding. */
const SUBMIT_TIMEOUT_MS = 15000;

const emptyForm = {
  name: "",
  email: "",
  company: "",
  phone: "",
  projectType: staticProjectTypes[0],
  timeline: staticTimelineOptions[0],
  // Budget is optional: nothing is pre-selected, so we never record a bracket
  // the visitor did not actually choose.
  budget: "",
  message: "",
  // Honeypot — hidden in the UI, filled only by bots. Kept out of emptyForm
  // display order but still submitted so /api/contact can silently drop spam.
  website: "",
};

const Contact = () => {
  const sectionRef = React.useRef(null);
  const isInView = useInView(sectionRef, { once: true, margin: "-80px" });
  const siteConfig = useSiteConfig();

  // Option lists start from the static copy (so the form is usable on first
  // paint) and are refreshed from the API, which is the single source of
  // truth the server validates against. A failure keeps the static lists.
  const [options, setOptions] = useState({
    projectTypes: staticProjectTypes,
    budgetRanges: staticBudgetRanges,
    timelines: staticTimelineOptions,
  });
  const { projectTypes, budgetRanges, timelines: timelineOptions } = options;

  useEffect(() => {
    let cancelled = false;
    getFormOptions().then((live) => {
      if (!cancelled) setOptions(live);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  // idle | submitting | success | stored | error
  const [status, setStatus] = useState("idle");
  const [formError, setFormError] = useState("");
  // Move screen-reader focus onto the result banner once it renders, so a
  // submitted form is announced instead of the focus staying on the button.
  const statusRef = React.useRef(null);
  React.useEffect(() => {
    if (status === "success" || status === "stored" || status === "error") {
      statusRef.current?.focus();
    }
  }, [status]);

  const setField = (key) => (event) => {
    const { value } = event.target;
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
    // A stale failure banner should not linger once the visitor edits.
    if (formError) setFormError("");
  };

  /* ── Validation ── */
  const validate = () => {
    const next = {};
    const name = form.name.trim();
    const email = form.email.trim();

    if (!name) next.name = "Please tell us your name.";
    else if (name.length < 2) next.name = "That name looks too short.";

    if (!email) next.email = "We need an email to reply to.";
    else if (!EMAIL_RE.test(email)) next.email = "That email looks incomplete.";

    if (form.phone.trim() && form.phone.trim().replace(/\D/g, "").length < 7) {
      next.phone = "Please enter a reachable phone number.";
    }

    if (form.message.trim().length < 12) {
      next.message =
        "A sentence or two about the project helps us reply properly.";
    }

    // Length caps mirror the route handler / API DTO; catching them here
    // keeps a long paste from being rejected after the round trip.
    for (const [field, max] of Object.entries(MAX_LENGTHS)) {
      if (String(form[field] ?? "").length > max) {
        next[field] = `Keep this under ${max} characters.`;
      }
    }

    return next;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (status === "submitting") return;

    const nextErrors = validate();
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setStatus("idle");
      // Send keyboard users to the first problem instead of leaving them to
      // hunt for the red text.
      const firstInvalid = Object.keys(nextErrors)[0];
      document.getElementById(`contact-${firstInvalid}`)?.focus();
      return;
    }

    setStatus("submitting");
    try {
      // Local route handler validates, then forwards to the NestJS API.
      // If the API is unreachable it still returns 202 with a "stored"
      // flag so the visitor never hits a dead end.
      // Budget is optional and starts unselected — send the option defaults
      // for the two selects instead of leaving them undefined.
      const payload = {
        ...form,
        projectType: form.projectType || projectTypes[0],
        timeline: form.timeline || timelineOptions[0],
      };

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), SUBMIT_TIMEOUT_MS);

      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));

      const body = await response.json().catch(() => null);

      if (response.status === 422) {
        // Server-side validation rejected the payload. Map any per-field
        // messages onto the form; if the API gave none we still surface the
        // reason instead of failing silently.
        if (body?.errors && Object.keys(body.errors).length) {
          setErrors(body.errors);
          setStatus("idle");
          const firstInvalid = Object.keys(body.errors)[0];
          document.getElementById(`contact-${firstInvalid}`)?.focus();
        } else {
          setFormError(
            body?.message ||
              "The form was rejected. Please review your details and try again.",
          );
          setStatus("error");
        }
        return;
      }

      if (response.status === 429) {
        setFormError(
          "Too many enquiries from this network. Wait a minute and try again, or email us directly.",
        );
        setStatus("error");
        return;
      }

      if (!response.ok) throw new Error(`Request failed: ${response.status}`);

      setFormError("");
      setStatus(body?.stored === "local" ? "stored" : "success");
      setForm(emptyForm);
    } catch (error) {
      // Keep everything the visitor typed — only the status changes — so a
      // retry is one click rather than re-typing the brief.
      console.error("[contact] submit failed:", error);
      setFormError(
        error?.name === "AbortError"
          ? "The request timed out. Check your connection and try again."
          : "",
      );
      setStatus("error");
    }
  };

  /* A mailto fallback so the enquiry is never lost, even if the API is down. */
  const mailtoHref = useMemo(() => {
    const body = [
      `Name: ${form.name}`,
      `Email: ${form.email}`,
      `Company: ${form.company || "—"}`,
      `Phone: ${form.phone || "—"}`,
      `Project type: ${form.projectType}`,
      `Budget: ${form.budget || "Not specified"}`,
      `Timeline: ${form.timeline}`,
      "",
      form.message,
    ].join("\n");
    return `mailto:${siteConfig.email}?subject=${encodeURIComponent(
      "New project enquiry",
    )}&body=${encodeURIComponent(body)}`;
  }, [form, siteConfig.email]);

  return (
    <Section id="contact" ref={sectionRef}>
      <SectionDivider />
      <SectionTitle main>Start a Project</SectionTitle>
      <SectionText>
        Tell us what you are building and we will come back with scope, timeline
        and custom pricing upon request. No discovery invoice, no obligation.
      </SectionText>

      <ContactGrid>
        {/* ── Enquiry form ── */}
        <motion.div
          initial={{ opacity: 0, y: 44 }}
          animate={isInView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        >
          <FormCard onSubmit={handleSubmit} noValidate>
            {status === "success" && (
              <StatusBox
                $tone="success"
                role="status"
                tabIndex={-1}
                ref={statusRef}
              >
                <span>
                  <strong>Enquiry received.</strong> We reply to every brief{" "}
                  {formatResponseTime(siteConfig.responseTime)}. Check your
                  inbox — and your spam folder, just in case.
                </span>
              </StatusBox>
            )}

            {status === "stored" && (
              <StatusBox
                $tone="success"
                role="status"
                tabIndex={-1}
                ref={status === "stored" ? statusRef : undefined}
              >
                <span>
                  <strong>Enquiry received.</strong> We reply to every brief{" "}
                  {formatResponseTime(siteConfig.responseTime)}. Our booking
                  system was briefly unreachable, so if you do not hear back,{" "}
                  <a href={mailtoHref}>email us directly</a>.
                </span>
              </StatusBox>
            )}

            {status === "error" && (
              <StatusBox
                $tone="error"
                role="alert"
                tabIndex={-1}
                ref={status === "error" ? statusRef : undefined}
              >
                <span>
                  <strong>We could not send that.</strong>{" "}
                  {formError || "The form endpoint is unreachable right now."}{" "}
                  Your answers are still here —{" "}
                  <button
                    type="button"
                    className="inline"
                    onClick={handleSubmit}
                  >
                    try again
                  </button>{" "}
                  or <a href={mailtoHref}>email us instead</a>.
                </span>
              </StatusBox>
            )}

            <FieldRow>
              <Field>
                <Label htmlFor="contact-name">
                  Full name<span className="required">*</span>
                </Label>
                <Input
                  id="contact-name"
                  name="name"
                  type="text"
                  autoComplete="name"
                  placeholder="Nour Ibrahim"
                  value={form.name}
                  onChange={setField("name")}
                  $invalid={Boolean(errors.name)}
                  aria-invalid={Boolean(errors.name)}
                />
                {/* Reserved line so showing/hiding the error never moves
                    the submit button under the visitor's pointer. */}
                <FieldSlot>
                  {errors.name && <ErrorText>{errors.name}</ErrorText>}
                </FieldSlot>
              </Field>

              <Field>
                <Label htmlFor="contact-email">
                  Work email<span className="required">*</span>
                </Label>
                <Input
                  id="contact-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@company.com"
                  value={form.email}
                  onChange={setField("email")}
                  $invalid={Boolean(errors.email)}
                  aria-invalid={Boolean(errors.email)}
                />
                <FieldSlot>
                  {errors.email && <ErrorText>{errors.email}</ErrorText>}
                </FieldSlot>
              </Field>
            </FieldRow>

            <FieldRow>
              <Field>
                <Label htmlFor="contact-company">Company</Label>
                <Input
                  id="contact-company"
                  name="company"
                  type="text"
                  autoComplete="organization"
                  placeholder="Optional"
                  value={form.company}
                  onChange={setField("company")}
                />
              </Field>

              <Field>
                <Label htmlFor="contact-phone">Phone / WhatsApp</Label>
                <Input
                  id="contact-phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  placeholder="+20 1XX XXX XXXX"
                  value={form.phone}
                  onChange={setField("phone")}
                  $invalid={Boolean(errors.phone)}
                  aria-invalid={Boolean(errors.phone)}
                />
                <FieldSlot>
                  {errors.phone && <ErrorText>{errors.phone}</ErrorText>}
                </FieldSlot>
              </Field>
            </FieldRow>

            <FieldRow>
              <Field>
                <Label htmlFor="contact-type">What do you need?</Label>
                <Select
                  id="contact-type"
                  name="projectType"
                  value={form.projectType}
                  onChange={setField("projectType")}
                >
                  {projectTypes.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field>
                <Label htmlFor="contact-timeline">
                  When do you want to start?
                </Label>
                <Select
                  id="contact-timeline"
                  name="timeline"
                  value={form.timeline}
                  onChange={setField("timeline")}
                >
                  {timelineOptions.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </Field>
            </FieldRow>

            <Field>
              <Label as="span" id="budget-label">
                Budget bracket <em>(optional)</em>
              </Label>
              <ChipGroup role="group" aria-labelledby="budget-label">
                {budgetRanges.map((range) => {
                  const active = form.budget === range;
                  return (
                    <Chip
                      key={range}
                      type="button"
                      $active={active}
                      aria-pressed={active}
                      onClick={() => {
                        // Clicking the active chip clears it — the choice is
                        // optional and should be reversible.
                        setForm((prev) => ({
                          ...prev,
                          budget: active ? "" : range,
                        }));
                      }}
                    >
                      {range}
                    </Chip>
                  );
                })}
              </ChipGroup>
            </Field>

            <Field>
              <Label htmlFor="contact-message">
                Project details<span className="required">*</span>
              </Label>
              <TextArea
                id="contact-message"
                name="message"
                placeholder="Users, key features, must-have integrations, deadline — whatever you already know."
                value={form.message}
                onChange={setField("message")}
                $invalid={Boolean(errors.message)}
                aria-invalid={Boolean(errors.message)}
              />
              <FieldSlot>
                {errors.message && <ErrorText>{errors.message}</ErrorText>}
              </FieldSlot>
            </Field>

            {/* Honeypot — hidden from humans via CSS, present in the DOM so
                bots that fill every field get silently dropped by the route
                handler. Name is deliberately boring ("website"). */}
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                left: "-9999px",
                width: "1px",
                height: "1px",
                overflow: "hidden",
              }}
            >
              <label htmlFor="contact-website">Website</label>
              <Input
                id="contact-website"
                name="website"
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={form.website}
                onChange={setField("website")}
              />
            </div>

            <SubmitRow>
              <SubmitButton type="submit" disabled={status === "submitting"}>
                {status === "submitting" ? (
                  <>
                    <Spinner aria-hidden="true" /> Sending…
                  </>
                ) : (
                  "Send Enquiry"
                )}
              </SubmitButton>

              <FormNote>
                Prefer email? Write to{" "}
                <a href={`mailto:${siteConfig.email}`}>{siteConfig.email}</a>.
                We reply {formatResponseTime(siteConfig.responseTime)}. Your
                details are only used to answer this enquiry.
              </FormNote>
            </SubmitRow>
          </FormCard>
        </motion.div>

        {/* ── Contact rail ── */}
        <motion.div
          initial={{ opacity: 0, y: 44 }}
          animate={isInView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.6, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
        >
          <ContactRail>
            <RailCard>
              <RailTitle>Direct lines</RailTitle>
              <RailRow
                href={siteConfig.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="icon">
                  <MdOutlineWhatsapp size="2rem" />
                </span>
                Start a WhatsApp chat
              </RailRow>
              <RailRow href={siteConfig.phoneHref}>
                <span className="icon">
                  <MdOutlinePhone size="2rem" />
                </span>
                {siteConfig.phoneDisplay}
              </RailRow>
              <RailRow href={`mailto:${siteConfig.email}`}>
                <span className="icon">
                  <MdOutlineMailOutline size="2rem" />
                </span>
                {siteConfig.email}
              </RailRow>
              <RailRow as="span" style={{ cursor: "default" }}>
                <span className="icon">
                  <MdOutlinePlace size="2rem" />
                </span>
                {siteConfig.address}
              </RailRow>
            </RailCard>

            <RailCard>
              <RailTitle>Working hours</RailTitle>
              <RailFact>
                <span>Sunday – Thursday</span>
                <strong>9:00 – 18:00</strong>
              </RailFact>
              <RailFact>
                <span>Friday – Saturday</span>
                <strong>Support only</strong>
              </RailFact>
              <RailFact>
                <span>Timezone</span>
                <strong>GMT+2 (Cairo)</strong>
              </RailFact>
              <RailFact>
                <span>First reply</span>
                <strong>{siteConfig.responseTime}</strong>
              </RailFact>
            </RailCard>

            <RailCard>
              <RailTitle>Not a form person?</RailTitle>
              <RailFact>
                <span>Available on</span>
                <strong>WhatsApp · Email</strong>
              </RailFact>
              {/* A prefilled message means the visitor lands in the chat with
                  the right context instead of an empty thread. */}
              <WhatsappButton
                href={`${siteConfig.whatsapp}?text=${encodeURIComponent(
                  "Hi Taxi, I would like to discuss a project.",
                )}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MdOutlineWhatsapp size="2rem" />
                Message us on WhatsApp
              </WhatsappButton>
              <RailFact style={{ marginTop: "12px" }}>
                <span>Prefer to talk?</span>
                <a href={siteConfig.phoneHref}>
                  Call {siteConfig.phoneDisplay}
                </a>
              </RailFact>
            </RailCard>
          </ContactRail>
        </motion.div>
      </ContactGrid>
    </Section>
  );
};

export default Contact;
