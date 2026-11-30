"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

const Toaster = (props: ToasterProps) => (
  <Sonner
    dir="rtl"
    position="top-center"
    richColors
    closeButton
    toastOptions={{ style: { fontFamily: "var(--font-arabic)" } }}
    {...props}
  />
);

export { Toaster };
