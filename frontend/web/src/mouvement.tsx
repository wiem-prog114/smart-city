import { useEffect, useLayoutEffect, useRef, useState } from "react";

export const mouvementReduit = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Un chiffre qui rejoint sa nouvelle valeur au lieu d'y sauter. */
export function Nombre({ valeur, format }: { valeur: number | null | undefined; format: (v: number | null | undefined) => string }) {
  const [affiche, setAffiche] = useState(valeur);
  const courant = useRef(valeur);
  useEffect(() => {
    const depart = courant.current;
    const poser = (v: typeof valeur) => {
      courant.current = v;
      setAffiche(v);
    };
    if (depart === valeur) return;
    if (depart == null || valeur == null || mouvementReduit()) return poser(valeur);
    const t0 = performance.now();
    let image = requestAnimationFrame(function avancer(t) {
      const p = Math.min(1, Math.max(0, (t - t0) / 700));
      poser(p < 1 ? depart + (valeur - depart) * (1 - (1 - p) ** 3) : valeur);
      if (p < 1) image = requestAnimationFrame(avancer);
    });
    return () => cancelAnimationFrame(image);
  }, [valeur]);
  return <>{format(affiche)}</>;
}

/** Quand l'ordre d'une liste change, chaque ligne (data-cle) glisse vers sa place. */
export function useGlissement<E extends HTMLElement>() {
  const liste = useRef<E>(null);
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const avant = places.current;
    const apres = new Map<string, number>();
    for (const e of liste.current?.querySelectorAll<HTMLElement>("[data-cle]") ?? []) {
      const cle = e.dataset.cle!;
      apres.set(cle, e.offsetTop);
      if (!avant.size || !e.animate || mouvementReduit()) continue;
      const ecart = (avant.get(cle) ?? NaN) - e.offsetTop;
      if (Number.isNaN(ecart)) e.animate([{ opacity: 0, transform: "translateX(-14px)" }, { opacity: 1, transform: "none" }], { duration: 500, easing: "ease-out" });
      else if (ecart) e.animate([{ transform: `translateY(${ecart}px)` }, { transform: "none" }], { duration: 650, easing: "cubic-bezier(.3,.9,.3,1)" });
    }
    places.current = apres;
  });
  return liste;
}
