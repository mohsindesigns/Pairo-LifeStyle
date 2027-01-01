"use client";

import { useEffect } from "react";

const CHAT_API = process.env.NEXT_PUBLIC_CHAT_API?.replace(/\/+$/, "");
const CHAT_KEY = process.env.NEXT_PUBLIC_CHAT_KEY;
const LOADER_ID = "pairo-chat-widget-loader";

/**
 * Live-chat / AI assistant widget (self-hosted ChatBot platform).
 * Mounted only on storefront routes by LayoutWrapper. Injects the loader manually (not next/script) so that
 * leaving the storefront (admin, affiliate, profile) can fully tear the widget down and returning re-creates it.
 */
export default function ChatWidget() {
  useEffect(() => {
    if (!CHAT_API || !CHAT_KEY || window.ChatWidget || document.getElementById(LOADER_ID)) return;

    const script = document.createElement("script");
    script.id = LOADER_ID;
    script.src = `${CHAT_API}/widget/loader.js`;
    script.dataset.key = CHAT_KEY;
    script.dataset.api = CHAT_API;
    script.defer = true;
    document.body.appendChild(script);

    return () => {
      try {
        window.ChatWidget?.destroy();
      } catch (err) {}
      delete window.ChatWidget;
      script.remove();
    };
  }, []);

  return null;
}
