// Вмикає режим приватності: поки він увімкнений, маскує на екрані імена, адреси й користувачів хостів та IP-адреси.
import { useEffect, useRef } from "react";
import { useAppState } from "@/lib/api";
import { useSettings } from "@/lib/settings";
import { startRedaction } from "@/lib/redact";
import { tokensFromHosts } from "@/lib/redactCore.js";

export default function PrivacyMask() {
  const { settings } = useSettings();
  const { hosts } = useAppState();
  const tokens = useRef<string[]>([]);
  tokens.current = tokensFromHosts(hosts, settings.profileName);

  // Зміна списку хостів перезапускає скан (спостерігач бачить лише зміни DOM, а не нові токени)
  useEffect(() => {
    if (!settings.privacyMode) return;
    return startRedaction(() => tokens.current);
  }, [settings.privacyMode, hosts.length]);

  return null;
}
