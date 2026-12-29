import { useEffect, useState } from "react";

/** Lecture à voix haute par le téléphone lui-même. `null` s'il n'a pas de voix française. */
export function useVoix() {
  const synthese = typeof speechSynthesis === "undefined" ? null : speechSynthesis;
  const [voix, setVoix] = useState<SpeechSynthesisVoice | null>(null);
  const [parle, setParle] = useState(false);
  useEffect(() => {
    if (!synthese) return;
    const choisir = () => setVoix(synthese.getVoices().find((v) => v.lang.toLowerCase().startsWith("fr")) ?? null);
    choisir();
    synthese.addEventListener?.("voiceschanged", choisir);
    return () => {
      synthese.removeEventListener?.("voiceschanged", choisir);
      synthese.cancel();
      setParle(false);
    };
  }, [synthese]);
  if (!synthese || !voix) return null;
  return {
    parle,
    dire: (texte: string) => {
      synthese.cancel();
      if (parle) return setParle(false);
      const u = new SpeechSynthesisUtterance(texte);
      u.voice = voix;
      u.lang = voix.lang;
      u.rate = 0.9;
      u.onend = u.onerror = () => setParle(false);
      setParle(true);
      synthese.speak(u);
    },
  };
}
