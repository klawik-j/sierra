import { Mic, MicOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useLocale, useT } from "../i18n";
import { cx } from "./cx";

type SpeechRec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  onresult: (e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void;
  onend: () => void;
  onerror: () => void;
};

type SpeechCtor = new () => SpeechRec;

const speechCtor = () => (window as unknown as { SpeechRecognition?: SpeechCtor }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: SpeechCtor }).webkitSpeechRecognition;

/** Joins dictated text onto existing text with sensible spacing. */
export function appendText(prev: string, addition: string) {
  const text = addition.trim();
  if (!text) return prev;
  if (!prev.trim()) return text.charAt(0).toUpperCase() + text.slice(1);
  return /[\s\n]$/.test(prev) ? prev + text : `${prev} ${text}`;
}

/**
 * Speak instead of typing (Web Speech API). Hidden where the browser has no speech
 * recognition; the phone keyboard's own microphone keeps working there.
 */
export function DictateButton({ onText, compact }: { onText: (text: string) => void; compact?: boolean }) {
  const t = useT();
  const { locale } = useLocale();
  const [active, setActive] = useState(false);
  const rec = useRef<SpeechRec | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  useEffect(() => () => rec.current?.stop(), []);
  const Ctor = speechCtor();
  if (!Ctor) return null;
  const toggle = () => {
    if (active) {
      rec.current?.stop();
      return;
    }
    const r = new Ctor();
    r.lang = locale === "pl" ? "pl-PL" : "en-GB";
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i]!.isFinal) onTextRef.current(e.results[i]![0].transcript.trim());
    };
    r.onend = () => setActive(false);
    r.onerror = () => setActive(false);
    rec.current = r;
    try {
      r.start();
      setActive(true);
    } catch {
      setActive(false);
    }
  };
  const text = active ? t("dictate.stop") : t("dictate.start");
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={active}
      aria-label={text}
      title={text}
      className={cx(
        "inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-sm font-semibold transition-colors duration-150",
        active ? "animate-pulse bg-danger text-surface" : "bg-primary-soft text-primary-ink hover:brightness-95",
      )}
    >
      {active ? <MicOff size={16} aria-hidden /> : <Mic size={16} aria-hidden />}
      {!compact && text}
    </button>
  );
}
